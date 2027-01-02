/**
 * Stock Count (ការរាប់ស្តុក) — Google Apps Script backend for isteel-app.pages.dev/stock-count/.
 * Digital stock card per bin: one bin = one SKU. Replaces the paper stock card for cycle counts.
 *
 * Bound to the "SSK-STOCK-COUNT" Google Sheet (Extensions > Apps Script inside that sheet). Tabs:
 *   Bin Master  one row per bin: Bin, Warehouse, SKU, Description, UoM, Pcs per Bundle, Book Qty, Active (+ last count, filled by the app)
 *   Stock Ledger  one row per posted movement (In, Out, Transfer); the digital stock card. Never edited by the app.
 *   Counts      one row per counted or issued SKU line (the history / digital stock card), written by header name.
 *   Who may count: the Users tab of the Fuel Refill sheet (USERS_SHEET_ID), tick box ការរាប់ស្តុក.
 *   Settings    TOLERANCE_PCS, DAILY_LIST_SIZE, ACCURACY_WINDOW
 * Drive folder "Stock Count Photos": one photo per count with a difference (SHORT or OVER).
 *
 * Script Properties (Project Settings > Script properties):
 *   GOOGLE_CLIENT_ID   same Client ID as the other iSteel apps (web/config.js)
 *   SESSION_SECRET     copy of the Fuel app's SESSION_SECRET, so one sign-in works in every app
 *   USERS_SHEET_ID     id of the Fuel Refill sheet (same as Inbound)
 *   SC_FOLDER_ID       made by setup(); Drive folder "Stock Count Photos"
 * Pure rules (countedPcs, countedQty, statusOf, validateCount, accuracyPct, todayList) live in rules.gs.
 */

const SH = { BIN: 'Bin Master', STK: 'Stock On Hand', CNT: 'Counts', SET: 'Settings', LED: 'Stock Ledger', PM: 'Product Master', VAR: 'Variance Log', VSN: 'Variance Snapshots', GI: 'GI Reconciliation', DOC: 'Doc Scans', TASK: 'Count Tasks', CMT: 'Stock Comments', MQ: 'Move Queue', PSA: 'PSA Transfers' };
// Product Master = pipe materials with pieces per bundle and kg per piece (from Kim's Product Master file). It turns a count in
// bundles / pieces into kg. Filled once from ProductMaster.gs when the tab is empty; after that the tab is edited by hand.
const PM_COLS = ['Material', 'Description', 'Pipe Size', 'Pcs per Bundle', 'Kg per Pc', 'Source'];
// Stock Ledger = the digital stock card: one row per posted movement (In, Out, Transfer Out, Transfer In). Rows are never edited
// or deleted by the app; a correction is a new movement. Book Qty in Stock On Hand is the running balance of each line.
const LED_COLS = ['Txn ID', 'Date', 'Time', 'Type', 'Bin', 'Material', 'Description', 'Batch', 'SLOC', 'UoM', 'In', 'Out', 'Balance',
  'Reference', 'Other Bin', 'Transfer ID', 'Remark', 'User', 'Request ID', 'Reverses', 'Entered At'];   // Entered At = real save time of a late entry
// Bin Master = bin master data only (bin, warehouse, active). Stock On Hand = what is in each bin (from MB52): book qty per SKU, batch and SLOC.
const BIN_COLS = ['Bin', 'Warehouse', 'Active', 'Last Count', 'Last Status'];
const STK_COLS = ['Bin', 'Material', 'Description', 'Batch', 'SLOC', 'UoM', 'Pcs per Bundle', 'Book Qty',
  'Counted Qty Bundle', 'Counted Qty Kg', 'Counted Qty Pcs', 'Total Counted Qty Kg', 'Difference', 'Count Date', 'Count Time'];
// Counts tab as Kim set it on 13 Nov. Rows are written by header name (appendCount_), so columns can be moved,
// renamed back to the old names, or added (Out Qty, Counted Qty, Diff, Status, Photo, Note) without changing the code.
const CNT_COLS = ['Count ID', 'Type', 'Date', 'Time', 'Actual Bin', 'SAP Bin', 'SKU', 'Description', 'Batch No', 'Sloc', 'On Hand', 'OH UoM',
  'Counted Qty', 'Remark', 'Counted By'];
const SET_COLS = ['Setting', 'Value', 'Note'];
const SET_SEED = [
  ['TOLERANCE_PCS', '0', 'Difference allowed without a photo (pcs). 0 = must match exactly.'],
  ['DAILY_LIST_SIZE', '20', 'Bins shown in Today\'s count list'],
  ['ACCURACY_WINDOW', '10', 'Last N counts per bin used for the accuracy score'],
];
const MAX_PHOTO_BYTES = 4 * 1024 * 1024;
const TZ = 'Asia/Phnom_Penh';

// ---------------------------------------------------------------- web entry points
function doGet() { return json_({ ok: true, app: 'Stock Count' }); }

function doPost(e) {
  let body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return json_({ ok: false, error: 'BAD: Bad request' }); }
  try {
    if (body.action === 'pmSync') return json_({ ok: true, data: pmSync_(body) });   // Kim's PC pushes the Excel Product Master (key, no sign-in)
    if (body.action === 'sapFilePush') return json_({ ok: true, data: sapFilePush_(body) });   // Kim's PC pushes the newest MB51 / MB52 / EWM file (key, no sign-in)
    if (body.action === 'sapSlocs') return json_({ ok: true, data: sapSlocsKey_(body) });   // Kim's PC asks which SLocs to keep before it sends
    if (body.action === 'mdBackup') return json_({ ok: true, data: mdBackup_(body) });   // Kim's PC pulls a nightly Excel copy of the master sheet
    const user = authenticate_(body.token);
    const out = { ok: true, data: route_(body.action, body.payload || {}, user) };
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
    case 'ver': return { v: scVer_() };
    case 'boot': return boot_(user);
    case 'bin': return binInfo_(user, p.bin);
    case 'binAdd': return withLock_(() => binAdd_(user, p));
    case 'labelList': return labelList_(user);
    case 'labelGet': return labelGet_(user, p);
    case 'labelSave': return withLock_(() => labelSave_(user, p));
    case 'submit': return withLock_(() => submit_(user, p.count || {}));
    case 'out': return withLock_(() => out_(user, p.out || {}));
    case 'countUndo': return withLock_(() => countUndo_(user, p));
    case 'ledger': return ledger_(user, p);
    case 'move': if (p.q) { const r = mqRun_(user, [p])[0]; if (!r.ok) fail_(r.code, r.message); return r.res; } return withLock_(() => move_(user, p));
    case 'moveBatch': if (p.q) return { results: mqRun_(user, Array.isArray(p.lines) ? p.lines.slice(0, 80) : []) }; return moveBatch_(user, p);
    case 'qStatus': return { items: mqStatus_(Array.isArray(p.ids) ? p.ids.slice(0, 100) : []) };   // phones ask how their queued lines went   // Kim, 18 Dec 2026: Stock IN basket, all lines in one request
    case 'transfer': return withLock_(() => transfer_(user, p));
    case 'psaTransfer': return psaTransfer_(user, p);
    case 'psaList': return psaList_(user, p);
    case 'psaPhotos': return psaPhotos_(user, p);
    case 'psaMail': return psaMail_(user);
    case 'psaMailSave': return psaMailSave_(user, p);
    case 'card': return card_(user, p);
    case 'binCards': return binCards_(user, p);
    case 'countHist': return countHist_(user, p);
    case 'lastQ': return lastQ_(user);
    case 'editLine': return withLock_(() => editLine_(user, p));
    case 'products': return productTable_(user);
    case 'varSave': return withLock_(() => varSave_(user, p));
    case 'matchConfirm': return withLock_(() => matchConfirm_(user, p));
    case 'matchUndo': return withLock_(() => matchUndo_(user, p));
    case 'varList': return varList_(user);
    case 'stkCmtList': return stkCmtList_(user, p);
    case 'stkCmtSave': return withLock_(() => stkCmtSave_(user, p));
    case 'countBackSave': return withLock_(() => countBackSave_(user, p));
    case 'varUpdate': return withLock_(() => varUpdate_(user, p));
    case 'applyPlan': return applyPlan_(user, p);
    case 'applyDo': return withLock_(() => applyDo_(user, p));
    case 'applyUndo': return withLock_(() => applyUndo_(user, p));
    case 'reverse': return withLock_(() => reverse_(user, p));
    case 'fixMove': return withLock_(() => fixMove_(user, p));
    case 'giConfirm': return withLock_(() => giConfirm_(user, p));
    case 'giList': return giList_(user);
    case 'batches': return batches_(user);
    case 'batchLive': return withLock_(() => batchLive_(user, p));
    case 'giUndo': return withLock_(() => giUndo_(user, p));
    case 'docScan': return withLock_(() => docScan_(user, p));
    case 'docList': return docList_(user);
    case 'docDel': return withLock_(() => docDel_(user, p));
    case 'docNote': return withLock_(() => docNote_(user, p));
    case 'docMark': return withLock_(() => docMark_(user, p));
    case 'taskPeople': return taskPeople_(user);
    case 'invAssign': return withLock_(() => invAssign_(user, p));
    case 'taskAssign': return withLock_(() => taskAssign_(user, p));
    case 'taskList': return taskList_(user);
    case 'taskSeen': return withLock_(() => taskSeen_(user, p));
    case 'taskDel': return withLock_(() => taskDel_(user, p));
    case 'mailPeople': return mailPeople_(user);
    case 'mailReport': return mailReport_(user, p);
    case 'mailDraft': return mailDraft_(user, p);
    case 'sapFiles': return sapFiles_(user, p);
    case 'sapUpload': return sapUpload_(user, p);
    case 'sapCheck': return sapCheck_(user, p);
    case 'mbCompare': return mbCompare_(user, p);
    case 'sapCheckRun': return sapCheckRunNow_(user, p);
    case 'sapSetup': return withLock_(() => sapSetupSave_(user, p));
    default: fail_('BAD', 'Unknown action');
  }
}

// ---------------------------------------------------------------- SAP files from OneDrive (Kim, 3 Dec 2026)
// The team saves MB51 / MB52 / EWM exports in OneDrive ...\00. Data Warehouse\SAP Report Raw Data. A task on Kim's PC
// (tools/sap-file-sync) sends the newest file of each kind here every hour as gzip CSV, with the PM_SYNC_KEY. It is kept
// in Drive (Stock Count Photos folder) and the app loads it by itself, so nobody has to upload the file.
const SAP_KINDS = ['mb51', 'mb52', 'ewm'];
// Kim, 3 Dec (mockup A): MB52 / EWM files are kept per stock date (last 62 days), so the SAP check's Compare date
// picks the app stock AND the SAP file of the same day. SAP_F_<kind>_<yyyy-MM-dd> = one file; SAP_FILE_<kind> = the newest.
// Kim, 15 Dec 2026: upload from the app. The browser already kept only the needed columns and zipped them; here the same
// steps as an SAP Inbox file run (new templates turned into the old layout, kept SLocs only) and it is stored for everyone.
// A file of the same name still waiting in the SAP Inbox (e.g. one too big for Google) is moved to the bin.
function sapUpload_(user, p) {
  counter_(user);
  const name = String(p.name || '').slice(0, 200), kind = sapInboxKind_(name);
  if (!kind) fail_('BAD', 'The file name must have MB51, MB52, MB5B or EWM.', 'ឈ្មោះឯកសារត្រូវមាន MB51, MB52, MB5B ឬ EWM។');
  const date = sapInboxDate_(name, new Date());
  const text = Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(String(p.gz || '')), 'application/x-gzip', 'x.gz')).getDataAsString('UTF-8').replace(/^\uFEFF/, '');
  const grid0 = Utilities.parseCsv(text);
  if (kind === 'mb52' || kind === 'ewm') { try { sapBatchSave_(grid0); } catch (e) { console.warn('batch list: ' + e.message); } }   // every SLoc, before the SLoc filter
  const csv = sapInboxCsv_(kind, grid0);
  const rows = Math.max(0, csv.split('\r\n').length - 1);
  const gz = Utilities.gzip(Utilities.newBlob('\uFEFF' + csv, 'text/csv', 'x.csv')).getBytes();
  withLock_(() => sapFileStore_(kind, date, gz, name, fmt_(new Date(), 'yyyy-MM-dd HH:mm'), true));
  mbeRun_();
  try { const base = name.replace(/\.[^.]+$/, '').toLowerCase(), it = sapInboxFolder_().getFiles();
    while (it.hasNext()) { const f = it.next(); if (f.getName().replace(/\.[^.]+$/, '').toLowerCase() === base) f.setTrashed(true); } } catch (e) { /* Inbox not reachable: nothing to tidy */ }
  return { kind: kind, date: date, rows: rows };
}
// Batch -> material list from every uploaded MB52 / EWM (all SLocs, Kim 17 Dec 2026), kept in Drive as SAP-batches.json.
function sapBatchFile_() {
  const props = PropertiesService.getScriptProperties(), id = props.getProperty('SAP_BATCH_ID');
  if (id) { try { const f = DriveApp.getFileById(id); if (!f.isTrashed()) return f; } catch (e) { /* gone */ } }
  if (!props.getProperty('SC_FOLDER_ID')) props.setProperty('SC_FOLDER_ID', DriveApp.createFolder('Stock Count Photos').getId());
  const f = DriveApp.getFolderById(props.getProperty('SC_FOLDER_ID')).createFile('SAP-batches.json', '{}', 'application/json');
  props.setProperty('SAP_BATCH_ID', f.getId());
  return f;
}
function sapBatchSave_(grid) {
  const hr = grid.findIndex((r, i) => i < 30 && r.some(c => /^(material|product)( number)?$/i.test(String(c).trim())));
  if (hr < 0) return 0;
  const H = grid[hr].map(h => String(h).trim()), cM = H.findIndex(h => /^(material|product)( number)?$/i.test(h)), cB = H.findIndex(h => /^batch/i.test(h));
  const cU = H.findIndex(h => /^(base unit( of measure)?|uom|unit)$/i.test(h));
  if (cB < 0) return 0;
  const f = sapBatchFile_(); let map = {};
  try { map = JSON.parse(f.getBlob().getDataAsString() || '{}'); } catch (e) { map = {}; }
  let n = 0;
  grid.slice(hr + 1).forEach(r => { const b = String(r[cB] || '').trim(), m = String(r[cM] || '').trim().replace(/^0+(?=\d)/, ''); if (!b || !m) return; const k = (b + '|' + m).toUpperCase(), u = cU >= 0 ? String(r[cU] || '').trim().toUpperCase() : ''; if (!map[k] || (u && !map[k][2])) { map[k] = u ? [b, m, u] : [b, m]; n++; } });   // + UoM (Kim, 17 Dec)
  if (n) f.setContent(JSON.stringify(map));
  cacheDelBig_('BATJ');
  return n;
}
// Real-time MB52 from SAP (Kim, 18 Dec 2026): the daily file comes a day late. Any MB52 export (any template, any name) is read
// in the browser; only batch, material, UoM, SLoc and unrestricted qty come here. Batches join SAP-batches.json at once and the
// qty (kept SLocs only) is saved as SAP-batchqty.json, used for Stock IN auto-fill while it is newer than the daily MB52.
// It is NOT stored as a stock file, so the SAP check and the daily auto-check are not changed.
function batchLive_(user, p) {
  counter_(user);
  const rows = Array.isArray(p.rows) ? p.rows.slice(0, 200000) : [];
  if (!rows.length) fail_('BAD', 'No batch rows in the file.', 'គ្មានជួរ Batch ក្នុងឯកសារ។');
  const f = sapBatchFile_(); let map = {};
  try { map = JSON.parse(f.getBlob().getDataAsString() || '{}'); } catch (e) { map = {}; }
  const qty = {}; let added = 0, n = 0;
  rows.forEach(r => {
    if (!Array.isArray(r)) return;
    const b = String(r[0] || '').trim().slice(0, 40), m = String(r[1] || '').trim().replace(/^0+(?=\d)/, '').slice(0, 40), u = String(r[2] || '').trim().toUpperCase().slice(0, 10);
    if (!b || !m) return; n++;
    const k = (b + '|' + m).toUpperCase();
    if (!map[k]) { map[k] = u ? [b, m, u] : [b, m]; added++; } else if (u && map[k][2] !== u) map[k] = [map[k][0], map[k][1], u];
    const q = Number(String(r[4] == null ? '' : r[4]).replace(/,/g, ''));
    if (r[4] === '' || r[4] == null || !isFinite(q)) return;
    // Every SLoc counts (Kim, 19 Dec 2026): all SLocs in the file are summed, as the daily MB52 path does.
    qty[k] = Math.round(((qty[k] || 0) + q) * 1000) / 1000;
  });
  f.setContent(JSON.stringify(map));
  const at = fmt_(new Date(), 'yyyy-MM-dd HH:mm');
  if (Object.keys(qty).length) sapBatchQtyFile_().setContent(JSON.stringify({ at: at, by: String(p.name || '').slice(0, 120), qty: qty }));
  const c = CacheService.getScriptCache(); cacheDelBig_('BATJ'); c.remove('BATQ');
  return { rows: n, added: added, qty: Object.keys(qty).length, at: at };
}
function sapBatchQtyFile_() {
  const props = PropertiesService.getScriptProperties(), id = props.getProperty('SAP_BATCHQTY_ID');
  if (id) { try { const f = DriveApp.getFileById(id); if (!f.isTrashed()) return f; } catch (e) { /* gone */ } }
  if (!props.getProperty('SC_FOLDER_ID')) props.setProperty('SC_FOLDER_ID', DriveApp.createFolder('Stock Count Photos').getId());
  const f = DriveApp.getFolderById(props.getProperty('SC_FOLDER_ID')).createFile('SAP-batchqty.json', '{}', 'application/json');
  props.setProperty('SAP_BATCHQTY_ID', f.getId());
  return f;
}
function sapFilePush_(body) {
  const key = prop_('PM_SYNC_KEY');
  if (!key || String(body.key || '') !== key) fail_('AUTH', 'Wrong sync key.');
  // Kim, 24 Dec 2026: a complete file already stored for this date (upload or Inbox) is never replaced by the PC sync's cut copy.
  const old = JSON.parse(prop_('SAP_F_' + String(body.kind || '') + '_' + String(body.date || '')) || '{}');
  if (old.full) return { kind: body.kind, date: body.date, skipped: 'complete file kept' };
  MBE_SKIP_ = true;   // Kim, 24 Dec 2026: the PC sync file is already cut to the kept SLocs; it must not overwrite the MB52-EWM tab (full uploads / Inbox fill it)
  try { return sapFileStore_(String(body.kind || ''), String(body.date || ''), Utilities.base64Decode(String(body.gz || '')), String(body.file || ''), String(body.modified || '')); } finally { MBE_SKIP_ = false; MBE_JOB_ = null; }
}
function sapFileStore_(kind, date, bytes, name, modified, full) {
  if (SAP_KINDS.indexOf(kind) < 0) fail_('BAD', 'Unknown file kind.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) date = String(modified || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail_('BAD', 'No stock date for the file.');
  if (bytes.length < 50) fail_('BAD', 'Empty file.');
  const body = { file: name, modified: modified };
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('SC_FOLDER_ID')) props.setProperty('SC_FOLDER_ID', DriveApp.createFolder('Stock Count Photos').getId());
  const folder = DriveApp.getFolderById(props.getProperty('SC_FOLDER_ID'));
  const trash = id => { if (id) { try { DriveApp.getFileById(id).setTrashed(true); } catch (e) { /* already gone */ } } };
  const pk = 'SAP_F_' + kind + '_' + date;
  const old = JSON.parse(props.getProperty(pk) || '{}');
  const f = sapSub_(kind).createFile(Utilities.newBlob(bytes, 'application/gzip', 'SAP-' + kind + '-' + date + '.csv.gz'));
  trash(old.id);
  const meta = { id: f.getId(), date: date, file: String(body.file || '').slice(0, 200), modified: String(body.modified || ''), at: Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm'), size: bytes.length, full: !!full };   // full = a complete file (upload or Inbox), not the PC sync's cut copy
  props.setProperty(pk, JSON.stringify(meta));
  const top = JSON.parse(props.getProperty('SAP_FILE_' + kind) || '{}');
  if (!top.date || date >= top.date) {
    if (top.id && !top.date) trash(top.id);   // the first version kept one file without a date
    props.setProperty('SAP_FILE_' + kind, JSON.stringify(meta));
  }
  // The same file sent before under another date (e.g. a month file first dated by its save day): drop the old entry.
  const all = props.getProperties();
  Object.keys(all).filter(k => k.indexOf('SAP_F_' + kind + '_') === 0 && k !== pk).forEach(k => {
    const m = JSON.parse(all[k] || '{}');
    if (m.file && m.file === meta.file) { trash(m.id); props.deleteProperty(k); delete all[k]; }
  });
  const newest = Object.keys(all).filter(k => k.indexOf('SAP_F_' + kind + '_') === 0).sort().pop();
  if (newest) props.setProperty('SAP_FILE_' + kind, all[newest] || JSON.stringify(meta));
  // Keep the last 62 stock dates of each kind.
  const mine = Object.keys(all).filter(k => k.indexOf('SAP_F_' + kind + '_') === 0).sort();
  mine.slice(0, Math.max(0, mine.length - 62)).forEach(k => { const m = JSON.parse(all[k] || '{}'); if (m.id !== meta.id) trash(m.id); props.deleteProperty(k); });
  if (newest === pk || !newest) MBE_JOB_ = { kind: kind, date: date, bytes: bytes, file: meta.file };   // the newest file of its kind also goes to the MB52-EWM tab, but AFTER the script lock is released (mbeRun_)
  return { kind: kind, date: date, file: meta.file, size: meta.size };
}
// Kim, 22 Dec 2026: tab "MB52-EWM" of the Stock Count sheet holds ONLY the latest MB52 and the latest EWM stock. A new file of one kind
// replaces that kind's rows; the other kind stays. Columns: Source, Stock Date, File, Storage Bin, SLoc, Plant, Material, Description, Batch, UoM, Qty.
const MBE_COLS = ['Source', 'Stock Date', 'File', 'Storage Bin', 'SLoc', 'Plant', 'Material', 'Description', 'Batch', 'UoM', 'Qty', 'Uploaded Date & Time'];   // Kim, 24 Dec 2026: upload stamp
function mbSheetSave_(kind, date, bytes, fileName) {
  if (kind !== 'mb52' && kind !== 'ewm') return;
  if (MBE_SKIP_) return;
  const rows = Utilities.parseCsv(kind === 'mb52' && MBE_FULL_ ? MBE_FULL_ : Utilities.ungzip(Utilities.newBlob(bytes, 'application/x-gzip', 'x.gz')).getDataAsString('UTF-8').replace(/^\uFEFF/, ''));
  MBE_FULL_ = null;
  const matHdr = c => /^(material|product)( ?(number|no\.?|code|num))?$/i.test(String(c).trim());
  const hr = rows.findIndex((r, i) => i < 15 && r.some(matHdr));
  if (hr < 0) return;
  const H = rows[hr].map(h => String(h).trim()), ix = re => H.findIndex(h => re.test(h));
  const cM = H.findIndex(matHdr), cB = ix(/^batch/i), cBin = ix(/^(storage bin|bin)$/i), cS = ix(/^(storage location|sloc|s\.?loc)$/i), cP = ix(/^plant$/i),
    cD = ix(/^(material description|product short description|product description|description)$/i), cU = ix(/^(base unit of measure|uom)$/i),
    cQ = ix(/^unrestricted/i) >= 0 ? ix(/^unrestricted/i) : ix(/^total$/i) >= 0 ? ix(/^total$/i) : ix(/^closing stock$/i);
  const src = kind.toUpperCase(), g = (r, c) => (c >= 0 ? String(r[c] == null ? '' : r[c]).trim() : '');
  // Admin supplies are left out (Kim, 24 Dec 2026): SLoc 1025 / 1010 "Admin Supplies" and material group 742000 "Admin. Supplies".
  const cG = ix(/^material group/i), adm = r => /^(1025|1010)$/.test(g(r, cS)) || (cG >= 0 && /^742000\b/.test(g(r, cG)));
  const stamp = fmt_(new Date(), 'yyyy-MM-dd HH:mm');   // when this file reached the tab
  const fresh = rows.slice(hr + 1).filter(r => g(r, cM) && !adm(r)).map(r => [src, date, fileName || '', g(r, cBin), g(r, cS), g(r, cP), g(r, cM), g(r, cD), g(r, cB), g(r, cU), g(r, cQ).replace(/,/g, ''), stamp]);
  if (!fresh.length) return;   // nothing readable in this file: keep what the tab already has
  const ss = ss_();
  let sh = ss.getSheetByName('MB52-EWM');
  if (!sh) sh = ss.insertSheet('MB52-EWM');
  const last = sh.getLastRow(), N = MBE_COLS.length;
  const keep = last > 1 && sh.getLastColumn() >= N && String(sh.getRange(1, 1).getValue()) === 'Source'
    ? sh.getRange(2, 1, last - 1, N).getValues().filter(r => String(r[0]) !== src).map(r => r.map(String)) : [];
  const all = keep.concat(fresh);
  // Kim, 24 Dec 2026: the tab can hold every SLoc of every plant (20K+ rows). Write first (in chunks, text format set once for the whole
  // columns), clear only what is left below, so a slow or failed write never leaves the tab empty.
  if (sh.getMaxRows() < all.length + 1) sh.insertRowsAfter(sh.getMaxRows(), all.length + 1 - sh.getMaxRows());
  sh.getRange(1, 1, 1, N).setValues([MBE_COLS]).setFontWeight('bold').setBackground('#011e41').setFontColor('#ffffff');
  sh.setFrozenRows(1);
  sh.getRange(2, 1, sh.getMaxRows() - 1, N).setNumberFormat('@');
  for (let p = 0; p < all.length; p += 4000) { const part = all.slice(p, p + 4000); sh.getRange(2 + p, 1, part.length, N).setValues(part); }
  if (last > all.length + 1) sh.getRange(all.length + 2, 1, last - all.length - 1, N).clearContent();
}
// ---------------------------------------------------------------- SAP Inbox in Google Drive (Kim, 4 Dec 2026)
// Anyone can drop the SAP exports (MB51 / MB52 / EWM, .xlsx .xls or .csv) in the Drive folder "SAP Inbox" (inside Stock Count
// Photos). Every 10 minutes Google reads each file, keeps only the columns and SLocs the app uses, stores it like the PC sync
// (small .csv.gz, one per date) and moves the original to the bin, so no PC is needed. Kind = MB51 / MB52 (or MB5B, same stock report: Kim 7 Dec) / EWM in the file
// name; date = YYYY-MM-DD or DD-MM-YYYY in the name, else the day it was uploaded. A "Final" file wins over others of its date.
const SAP_INBOX_KEEP = {
  mb51: /^(material|batch|reference|material document|purchase order|order|movement type|mvt.*|posting date|storage location|sloc|quantity|qty in unit of entry|base unit of measure|unit of entry|material description|time of entry|user name|movement type text|name 1|plant)$/i,
  mb52: /^(material|material description|plant|storage location|batch|unrestricted|base unit of measure|storage bin|material group.*|closing stock|opening stock|total receipt.*|total issue.*|from date|to date|special stock)$/i
};
// Kim, 8 Dec 2026: stored files go in sub-folders of Stock Count Photos ("MB51 …" for MB51 files and MB51 checks, "MB52 …"
// for MB52 / MB5B files and SAP checks, "EWM …"). Files are opened by id, so files moved by hand keep working.
function sapSub_(kind) {
  const props = PropertiesService.getScriptProperties(), pk = 'SAP_SUB_' + kind, id = props.getProperty(pk);
  if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) { /* found again below */ } }
  const parent = DriveApp.getFolderById(props.getProperty('SC_FOLDER_ID')), pre = kind.toUpperCase();
  const it = parent.getFolders(); let f = null;
  while (it.hasNext()) { const x = it.next(); if (String(x.getName()).toUpperCase().indexOf(pre) === 0) { f = x; break; } }
  if (!f) f = parent.createFolder(pre === 'MB51' ? 'MB51 - Material Movement Report' : pre === 'MB52' ? 'MB52 - Stock On Hand Report' : pre + ' - Stock by Bin');
  props.setProperty(pk, f.getId());
  return f;
}
function sapInboxFolder_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('SAP_INBOX_ID');
  if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) { /* made again below */ } }
  const parent = DriveApp.getFolderById(props.getProperty('SC_FOLDER_ID'));
  const it = parent.getFoldersByName('SAP Inbox'), f = it.hasNext() ? it.next() : parent.createFolder('SAP Inbox');
  props.setProperty('SAP_INBOX_ID', f.getId());
  return f;
}
function sapInboxKind_(name) { const n = name.toUpperCase(); return /MB51/.test(n) ? 'mb51' : /MB52|MB5B/.test(n) ? 'mb52' : /EWM/.test(n) ? 'ewm' : ''; }
function sapInboxDate_(name, up) {
  let m = name.match(/(20\d\d)[-_.](\d\d)[-_.](\d\d)/); if (m) return m[1] + '-' + m[2] + '-' + m[3];
  m = name.match(/(\d\d)[-_.](\d\d)[-_.](20\d\d)/); if (m) return m[3] + '-' + m[2] + '-' + m[1];
  m = name.match(/(20\d\d)[-_.](\d\d)(?!\d)/);   // a month file (MB51 - ... - 2026-07) = last day of that month
  if (m) return fmt_(new Date(Number(m[1]), Number(m[2]), 0, 12), 'yyyy-MM-dd');
  return fmt_(up, 'yyyy-MM-dd');
}
// The file as a grid of text: CSV as is; Excel is turned into a Google Sheet for a moment (Drive API copy) and read.
// Kim, 10 Dec 2026: a month of MB51 is ~21 MB. Only the columns the app uses are read (column by column), so big files fit
// in Google's 6-minute limit; the new SAP templates' column names count too.
const SAP_INBOX_NEWCOLS = /^(material number|material document number|batch number|base unit|reference document|purchasing document|order number|entry time|entered by|debit credit indicator|unrestricted stock)$/i;
function sapInboxGrid_(file, kind) {
  const name = file.getName();
  if (/\.csv$/i.test(name)) return Utilities.parseCsv(file.getBlob().getDataAsString('UTF-8').replace(/^﻿/, ''));
  const res = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + file.getId() + '/copy', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    payload: JSON.stringify({ name: 'SC temp copy', parents: ['root'], mimeType: 'application/vnd.google-apps.spreadsheet' })   // outside the Inbox, so it is never read as a new file
  });
  if (res.getResponseCode() !== 200) throw new Error('Google could not open the Excel file (' + res.getResponseCode() + ').');
  const tid = JSON.parse(res.getContentText()).id;
  try {
    const fast = sapInboxFast_(tid, kind);   // Kim, 15 Dec 2026: 14 days of MB51 (40K rows x 61 cols) ran past 6 minutes
    if (fast) return fast;
    const ss = SpreadsheetApp.openById(tid), tz = ss.getSpreadsheetTimeZone();
    const sh = ss.getSheets().reduce((a, b) => (b.getLastRow() > a.getLastRow() ? b : a));
    const nR = sh.getLastRow(), nC = sh.getLastColumn(), keep = SAP_INBOX_KEEP[kind];
    const top = nR && nC ? sh.getRange(1, 1, Math.min(20, nR), nC).getValues() : [];
    const h0 = top.findIndex(r => r.some(c => /^material( number)?$/i.test(String(c).trim())));
    let vals;
    if (keep && h0 >= 0) {
      const want = top[h0].map((c, i) => i).filter(i => { const h = String(top[h0][i]).trim(); return keep.test(h) || SAP_INBOX_NEWCOLS.test(h); });
      const cols = want.map(i => (nR > h0 + 1 ? sh.getRange(h0 + 2, i + 1, nR - h0 - 1, 1).getValues() : []));
      vals = [want.map(i => top[h0][i])].concat(Array.from({ length: Math.max(0, nR - h0 - 1) }, (_, r) => cols.map(c => c[r][0])));
    } else vals = sh.getDataRange().getValues();
    const hi = vals.findIndex(r => r.some(c => /^material( number)?$/i.test(String(c).trim())));
    const head = hi < 0 ? [] : vals[hi].map(c => String(c).trim());
    return vals.map((r, i) => r.map((v, c) => {
      if (!(v instanceof Date)) return v === null ? '' : String(v);
      if (i > hi && /^time/i.test(head[c] || '')) return Utilities.formatDate(v, tz, 'HH:mm:ss');
      return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
    }));
  } finally { try { DriveApp.getFileById(tid).setTrashed(true); } catch (e) { /* gone */ } }
}
// Fast read of the temp Google Sheet through the Sheets API: the wanted columns in ONE call, dates as serial numbers turned
// into yyyy-MM-dd here (no slow per-cell calls). Returns null when the API can't be used, so the old (slower) way runs.
function sapInboxFast_(tid, kind) {
  const keep = SAP_INBOX_KEEP[kind];
  if (!keep) return null;
  const api = 'https://sheets.googleapis.com/v4/spreadsheets/' + tid, hd = { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true };
  const get = url => { const r = UrlFetchApp.fetch(url, hd); if (r.getResponseCode() !== 200) throw new Error('Sheets API ' + r.getResponseCode()); return JSON.parse(r.getContentText()); };
  try {
    const sh = (get(api + '?fields=sheets.properties(title,gridProperties)').sheets || []).map(x => x.properties)
      .reduce((a, b) => (!a || b.gridProperties.rowCount > a.gridProperties.rowCount ? b : a), null);
    if (!sh) return null;
    const t = "'" + sh.title.replace(/'/g, "''") + "'";
    const top = get(api + '/values/' + encodeURIComponent(t + '!1:20')).values || [];
    const h0 = top.findIndex(r => (r || []).some(c => /^material( number)?$/i.test(String(c).trim())));
    if (h0 < 0) return null;
    const head = top[h0].map(c => String(c).trim());
    const want = head.map((h, i) => i).filter(i => keep.test(head[i]) || SAP_INBOX_NEWCOLS.test(head[i]));
    const col = i => { let n = i + 1, s = ''; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
    const q = want.map(i => 'ranges=' + encodeURIComponent(t + '!' + col(i) + (h0 + 2) + ':' + col(i))).join('&');
    const vr = get(api + '/values:batchGet?' + q + '&majorDimension=COLUMNS&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER').valueRanges || [];
    const cols = vr.map(v => ((v.values || [])[0]) || []), n = cols.reduce((a, c) => Math.max(a, c.length), 0);
    const two = x => (x < 10 ? '0' : '') + x;
    const cell = (v, h) => {
      if (v === undefined || v === null) return '';
      if (typeof v === 'number') {
        if (/date/i.test(h) && v > 20000 && v < 80000) { const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5); return d.toISOString().slice(0, 10); }
        if (/time/i.test(h) && v >= 0 && v < 1) { const x = Math.round(v * 86400); return two(Math.floor(x / 3600)) + ':' + two(Math.floor(x / 60) % 60) + ':' + two(x % 60); }
        return String(v);
      }
      const s = String(v);
      if (/date/i.test(h)) { const m = s.match(/^(\d{1,2})[\/.](\d{1,2})[\/.](20\d\d)$/); if (m) return m[3] + '-' + two(+m[2]) + '-' + two(+m[1]); }
      return s;
    };
    const hw = want.map(i => head[i]), out = [hw];
    for (let r = 0; r < n; r++) out.push(cols.map((c, k) => cell(c[r], hw[k])));
    return out;
  } catch (e) { console.log('fast read: ' + e.message); return null; }
}
// Kim, 8 Dec 2026: new SAP MB51 template ("Material Number", "Debit Credit Indicator", title rows above the header, all plants).
// It is turned into the old layout, so every reader works the same: Material without the leading zeros, issue (H) = minus and
// receipt (S) = plus (the new file shows issues as plus), Entry Time 094011 = 09:40:11. An old-layout file comes back unchanged.
const MB51_NEW_ = { 'material number': 'Material', 'material document number': 'Material Document', 'batch number': 'Batch', 'base unit': 'Base Unit of Measure',
  'reference document': 'Reference', 'purchasing document': 'Purchase order', 'order number': 'Order', 'entry time': 'Time of entry', 'entered by': 'User name' };
function mb51Norm_(grid) {
  const hi = grid.findIndex(r => r.some(c => /^material number$/i.test(String(c == null ? '' : c).trim())));
  if (hi < 0) return grid;
  const lc = grid[hi].map(c => String(c == null ? '' : c).trim().toLowerCase());
  if (lc.indexOf('material') >= 0) return grid;
  const im = lc.indexOf('material number'), iq = lc.indexOf('quantity'), idc = lc.indexOf('debit credit indicator'), it = lc.indexOf('entry time');
  const head = grid[hi].map((h, i) => MB51_NEW_[lc[i]] || String(h == null ? '' : h).trim());
  return [head].concat(grid.slice(hi + 1).map(r => {
    const o = r.slice();
    if (im >= 0) o[im] = String(o[im] == null ? '' : o[im]).trim().replace(/^0+(?=\d)/, '');
    if (iq >= 0 && idc >= 0) { const q = Number(String(o[iq] == null ? '' : o[iq]).replace(/[,\s-]/g, '')), dc = String(o[idc] || '').trim().toUpperCase();
      if (isFinite(q) && (dc === 'H' || dc === 'S')) o[iq] = String(dc === 'H' ? -q : q); }
    if (it >= 0) { const s = String(o[it] == null ? '' : o[it]).trim(); if (/^\d{5,6}$/.test(s)) { const p = ('0' + s).slice(-6); o[it] = p.slice(0, 2) + ':' + p.slice(2, 4) + ':' + p.slice(4); } }
    return o;
  }));
}
// Kim, 10 Dec 2026: new SAP MB52 template ("Material Number", "Batch Number", "Base Unit", "Unrestricted Stock", title rows
// above the header, all plants). Turned into the old layout so every reader works the same; an old-layout file comes back unchanged.
const MB52_NEW_ = { 'material number': 'Material', 'batch number': 'Batch', 'base unit': 'Base Unit of Measure', 'unrestricted stock': 'Unrestricted' };
function mb52Norm_(grid) {
  const hi = grid.findIndex(r => r.some(c => /^material number$/i.test(String(c == null ? '' : c).trim())));
  if (hi < 0) return grid;
  const lc = grid[hi].map(c => String(c == null ? '' : c).trim().toLowerCase());
  if (lc.indexOf('material') >= 0) return grid;
  const im = lc.indexOf('material number');
  const head = grid[hi].map((h, i) => MB52_NEW_[lc[i]] || String(h == null ? '' : h).trim());
  return [head].concat(grid.slice(hi + 1).map(r => { const o = r.slice(); o[im] = String(o[im] == null ? '' : o[im]).trim().replace(/^0+(?=\d)/, ''); return o; }));
}
// Same trim as the PC sync: only the columns the app reads, only the kept SLocs.
let MBE_SKIP_ = false;
let MBE_JOB_ = null;
/** Writes the MB52-EWM tab (about 20K rows, can take a minute). Runs outside the script lock, so people's saves never wait for it (Kim, 24 Dec 2026). */
function mbeRun_() {
  const j = MBE_JOB_; MBE_JOB_ = null;
  if (!j) return;
  const props = PropertiesService.getScriptProperties(), dl = LockService.getDocumentLock();
  if (!dl.tryLock(60000)) return;
  try { mbSheetSave_(j.kind, j.date, j.bytes, j.file); props.deleteProperty('SAP_MBE_ERR'); }
  catch (e) { console.warn('MB52-EWM sheet: ' + e.message); props.setProperty('SAP_MBE_ERR', fmt_(new Date(), 'yyyy-MM-dd HH:mm') + ' ' + String(e.message).slice(0, 200)); }
  finally { dl.releaseLock(); }
}
let MBE_FULL_ = null;   // unfiltered MB52 csv text of the file being stored (set by sapInboxCsv_, used by mbSheetSave_)
function sapInboxCsv_(kind, grid) {
  if (kind === 'mb51') grid = mb51Norm_(grid);
  if (kind === 'mb52') grid = mb52Norm_(grid);
  let hi = grid.findIndex(r => r.some(c => /^material$/i.test(String(c).trim())));
  if (hi < 0) throw new Error('No "Material" column found.');
  const head = grid[hi].map(c => String(c).trim()), re = SAP_INBOX_KEEP[kind];
  let cols = head.map((h, i) => i);
  if (re) cols = cols.filter(i => re.test(head[i]));
  let rows = grid.slice(hi + 1).filter(r => r.some(c => String(c).trim() !== ''));
  MBE_FULL_ = null;
  if (kind === 'mb52') {   // Kim, 24 Dec 2026: the MB52-EWM tab keeps EVERY SLoc / plant (not only the SLocs kept for the SAP check): remember the unfiltered rows
    const q0 = v => { v = String(v == null ? '' : v); return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    MBE_FULL_ = [cols.map(i => q0(head[i])).join(',')].concat(rows.map(r => cols.map(i => q0(r[i])).join(','))).join('\r\n');
  }
  // Kim, 24 Dec 2026: the stored file keeps EVERY SLoc. The SAP check and MB51 check filter by the kept SLocs themselves,
  // so the file no longer loses SLocs 1022-1027 etc. before the check can see them.
  const q = v => { v = String(v == null ? '' : v); return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  return [cols.map(i => q(head[i])).join(',')].concat(rows.map(r => cols.map(i => q(r[i])).join(','))).join('\r\n');
}
// Runs every 10 minutes (trigger made by authorize / Setup save). Stops after ~4 minutes; the rest wait for the next run.
function sapInboxTick() {
  const t0 = Date.now(), log = sapInboxRun_(240000);
  try { sapPropsClean_(); } catch (e) { console.log('clean: ' + e.message); }
  try { sapCatchUp_(Math.max(0, 300000 - (Date.now() - t0))); } catch (e) { console.log('catch-up: ' + e.message); }
  return log;
}
// Kim, 10 Dec 2026: Script properties are the app's own memory (files per day, check results); nobody edits them by hand.
// The app keeps them small: skip notes older than 62 days and notes about files no longer in the Inbox are removed.
function sapPropsClean_() {
  const props = PropertiesService.getScriptProperties(), all = props.getProperties(), cut = fmt_(new Date(Date.now() - 62 * 864e5), 'yyyy-MM-dd');
  const inInbox = {}; const it = sapInboxFolder_().getFiles(); while (it.hasNext()) inInbox[it.next().getId()] = 1;
  Object.keys(all).forEach(k => {
    const m = k.match(/^SAP_(?:MCK|CHK)_SKIP_(\d{4}-\d{2}-\d{2})$/);
    if (m && m[1] < cut) props.deleteProperty(k);
    const f = k.match(/^SAP_INBOX_(?:BAD|TRY)_(.+)$/);
    if (f && !inInbox[f[1]]) props.deleteProperty(k);
  });
}
// Kim, 9 Dec 2026: a file dropped in the Inbox is read within a minute. This light trigger only reads new Inbox files (no
// catch-up); a file that failed is not tried again until it changes, so a bad file never eats Google's daily run time.
function sapInboxQuick() { try { mqDrain_(20000, 3000); } catch (e) { /* the queue's own trigger will retry */ } return sapInboxRun_(50000); }   // also posts any waiting Move Queue lines, in case the queue's own trigger is not installed
function sapInboxRun_(budget) {
  // A flag (not the script lock, which people's saves use) so the 1-minute and 10-minute runs never read the same file twice.
  const cache = CacheService.getScriptCache();
  if (cache.get('sapInboxRun')) return [];
  cache.put('sapInboxRun', '1', 420);   // longer than Google's 6-minute limit, so a slow file is never read twice at once
  try {
  const t0 = Date.now(), folder = sapInboxFolder_(), it = folder.getFiles(), log = [], props = PropertiesService.getScriptProperties();
  while (it.hasNext() && Date.now() - t0 < budget) {
    const f = it.next(), name = f.getName(), kind = sapInboxKind_(name);
    // Old temp copies (before 4 Dec fix) landed in the Inbox and were read again ("tmp tmp ..."): trash them.
    if (/^tmp /i.test(name) && f.getMimeType() === MimeType.GOOGLE_SHEETS) { try { f.setTrashed(true); } catch (e) { /* not ours */ } continue; }
    if (!kind || !/\.(xlsx|xlsm|xls|csv)$/i.test(name) || /^~\$/.test(name) || f.getMimeType() === MimeType.GOOGLE_SHEETS) continue;   // not an SAP export (or an Excel ~$ temp file): left alone
    const badK = 'SAP_INBOX_BAD_' + f.getId(), tryK = 'SAP_INBOX_TRY_' + f.getId(), stamp = String(f.getLastUpdated().getTime());
    const bad = String(props.getProperty(badK) || '');
    if (bad === stamp || bad.indexOf(stamp + '|') === 0) continue;   // failed before and not changed since
    if (props.getProperty(tryK) === stamp) {   // the last run stopped while reading it (Google's 6-minute limit)
      const msg = 'Too big for Google to read in 6 minutes. Split it into smaller files (e.g. one week each).';
      props.setProperty(badK, stamp + '|' + msg); props.deleteProperty(tryK);
      props.setProperty('SAP_INBOX_ERR', fmt_(new Date(), 'yyyy-MM-dd HH:mm') + ' ' + name + ': ' + msg); log.push('ERROR ' + name + ': ' + msg); continue;
    }
    props.setProperty(tryK, stamp);
    try {
      const date = sapInboxDate_(name, f.getLastUpdated());
      const old = JSON.parse(prop_('SAP_F_' + kind + '_' + date) || '{}');
      if (!(/final/i.test(old.file || '') && !/final/i.test(name))) {
        const csv = sapInboxCsv_(kind, sapInboxGrid_(f, kind));
        const gz = Utilities.gzip(Utilities.newBlob('﻿' + csv, 'text/csv', 'x.csv')).getBytes();
        withLock_(() => sapFileStore_(kind, date, gz, name, fmt_(f.getLastUpdated(), 'yyyy-MM-dd HH:mm'), true));
        mbeRun_();
      }
      f.setTrashed(true);
      props.deleteProperty(badK); props.deleteProperty(tryK);
      log.push('OK ' + name);
    } catch (e) { log.push('ERROR ' + name + ': ' + e.message); props.deleteProperty(tryK); props.setProperty(badK, stamp + '|' + String(e.message).slice(0, 300)); props.setProperty('SAP_INBOX_ERR', fmt_(new Date(), 'yyyy-MM-dd HH:mm') + ' ' + name + ': ' + e.message); }
  }
  if (log.length) console.log(log.join('\n'));
  return log;
  } finally { cache.remove('sapInboxRun'); }
}
// out[kind] = the newest file's details; out.days[kind] = every kept stock date; p.kind (+ p.date) = out.file with that file's
// gzip CSV in base64 (unzipped in the browser).
function sapFiles_(user, p) {
  const props = PropertiesService.getScriptProperties(), all = props.getProperties(), out = { days: {} };
  const pub = m => ({ date: m.date || '', file: m.file, modified: m.modified, at: m.at, size: m.size });
  // A stored file deleted in Drive (Kim, 16 Dec: "I deleted all", still shown) is forgotten: one search lists the live files.
  try {
    const live = {}, it = DriveApp.searchFiles("title contains 'SAP-' and trashed = false");
    while (it.hasNext()) live[it.next().getId()] = 1;
    Object.keys(all).filter(x => /^SAP_(FILE|F)_/.test(x)).forEach(x => {
      let m = null; try { m = JSON.parse(all[x]); } catch (e) { /* bad entry */ }
      if (!m || !m.id || live[m.id]) return;
      props.deleteProperty(x); delete all[x];
    });
  } catch (e) { /* Drive search failed: show what is saved */ }
  SAP_KINDS.forEach(k => {
    if (all['SAP_FILE_' + k]) out[k] = pub(JSON.parse(all['SAP_FILE_' + k]));
    out.days[k] = Object.keys(all).filter(x => x.indexOf('SAP_F_' + k + '_') === 0).sort().reverse().map(x => pub(JSON.parse(all[x])));
  });
  // Files still in the SAP Inbox: waiting, or the reason they could not be read (Kim, 10 Dec).
  try {
    const it = sapInboxFolder_().getFiles(), files = [];
    while (it.hasNext() && files.length < 20) { const f = it.next(), n = f.getName();
      if (!sapInboxKind_(n) || /^~\$/.test(n) || f.getMimeType() === MimeType.GOOGLE_SHEETS) continue;
      const b = String(all['SAP_INBOX_BAD_' + f.getId()] || ''), st = String(f.getLastUpdated().getTime());
      files.push({ name: n, at: fmt_(f.getLastUpdated(), 'yyyy-MM-dd HH:mm'), err: b && b.indexOf(st) === 0 ? (b.split('|')[1] || 'Could not be read.') : '' }); }
    out.inbox = files;
  } catch (e) { out.inbox = []; }
  const k = String(p.kind || '');
  if (k) {
    const raw = p.date ? all['SAP_F_' + k + '_' + p.date] : all['SAP_FILE_' + k];
    if (raw) { const m = JSON.parse(raw); out.file = Object.assign(pub(m), { kind: k, gz: Utilities.base64Encode(DriveApp.getFileById(m.id).getBlob().getBytes()) }); }
  }
  return out;
}

// ---------------------------------------------------------------- Daily SAP auto-check (Kim, 3 Dec 2026)
// Mockup https://claude.ai/artifact/JhSX5qgVn4WwB9RuVfiTAX. Every hour from SAP_CHECK_HOUR (default 8:00) a trigger compares the
// app stock at the end of yesterday with yesterday's MB52, by Material + SLoc, for the SLocs kept (SAP_SLOCS; blank = the
// SLocs in Stock On Hand). Variances go to the Variance Log (the same cases as "Save variance"); the day's lines go to a small
// JSON file in Drive (SAP_CHK_<date> = its summary, last 62 days). It runs on Google, so Kim's PC may be off.
// Kim's PC asks for the same SLocs (action sapSlocs) and sends only those rows, so the files are small.
const SAP_LV = 'material+sloc';
const rnd3_ = v => Math.round((Number(v) || 0) * 1000) / 1000;
function sapAppSlocs_() { const m = {}; stock_('').forEach(l => { const k = String(l.sloc || '').trim(); if (k) m[k] = 1; }); return Object.keys(m).sort(); }
function sapSetupGet_() {
  const saved = prop_('SAP_SLOCS').split(',').map(x => x.trim()).filter(Boolean), hp = prop_('SAP_CHECK_HOUR'), h = Number(hp);
  let trig = false; try { trig = ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'sapAutoTick'); } catch (e) { /* run authorize once */ }
  // Compare by (Kim, 3 Dec: "blank is not always 1021, let me decide"): 'matsloc' = Material + SLoc, 'mat' = Material only.
  // MB51 compare (Kim, 4 Dec): 'ref' = Reference + Material + Batch, 'mat' = Product (each material's day total).
  return { slocs: saved, appSlocs: sapAppSlocs_(), hour: hp !== '' && h >= 0 && h <= 23 ? h : 8, trigger: trig, cmp: prop_('SAP_CMP_BY') === 'mat' ? 'mat' : 'matsloc', mbcmp: prop_('SAP_MB_CMP') === 'mat' ? 'mat' : 'ref' };
}
const sapKeep_ = st => [];   // Kim, 24 Dec 2026: every SLoc. An empty list = no SLoc filter (the PC sync sends everything, the checks compare everything)
function sapSlocsKey_(body) {
  const key = prop_('PM_SYNC_KEY');
  if (!key || String(body.key || '') !== key) fail_('AUTH', 'Wrong sync key.');
  return { slocs: sapKeep_(sapSetupGet_()) };
}
function sapTrigger_() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'sapAutoTick').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('sapAutoTick').timeBased().everyHours(1).create();
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'sapInboxTick').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('sapInboxTick').timeBased().everyMinutes(10).create();
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'sapInboxQuick').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('sapInboxQuick').timeBased().everyMinutes(1).create();
  sapInboxFolder_();
}
function sapSetupSave_(user, p) {
  const who = counter_(user);
  if (!who.admin) fail_('AUTH', 'Only admins can change the auto-check.', 'មានតែអ្នកគ្រប់គ្រងទេ ដែលអាចកែបាន។');
  const props = PropertiesService.getScriptProperties();
  if (Array.isArray(p.slocs)) props.setProperty('SAP_SLOCS', p.slocs.map(x => String(x).trim().toUpperCase()).filter(x => /^[A-Z0-9]{1,10}$/.test(x)).slice(0, 40).join(','));
  if (p.cmp === 'mat' || p.cmp === 'matsloc') props.setProperty('SAP_CMP_BY', p.cmp);
  if (p.mbcmp === 'mat' || p.mbcmp === 'ref') props.setProperty('SAP_MB_CMP', p.mbcmp);
  if (p.hour != null && Number(p.hour) >= 0 && Number(p.hour) <= 23) props.setProperty('SAP_CHECK_HOUR', String(Math.floor(Number(p.hour))));
  try { sapTrigger_(); } catch (e) { /* the triggers permission comes with running authorize once */ }
  return sapSetupGet_();
}
// Hourly trigger: from the check hour on, run yesterday's check once its MB52 is in (again when a newer MB52 of that day comes).
// Kim, 24 Dec 2026: NO automatic checks. People press Compare themselves; nothing is written to the Variance Log until Save variance.
// (The daily checks ran for minutes on the big MB52 and made saves wait. To switch them back on, set script property SAP_AUTOCHECK = 1.)
const sapAuto_ = () => prop_('SAP_AUTOCHECK') === '1';
function sapAutoTick() {
  if (!sapAuto_()) { try { invRemind_(); } catch (e) { console.log('investigation reminder: ' + e.message); } return; }
  const now = new Date(), st = sapSetupGet_();
  if (Number(fmt_(now, 'H')) < st.hour) return;
  const d = fmt_(new Date(now.getTime() - 864e5), 'yyyy-MM-dd');
  const f = prop_('SAP_F_mb52_' + d);
  if (f && JSON.parse(prop_('SAP_CHK_' + d) || '{}').fileId !== JSON.parse(f).id) withCheckLock_(() => sapCheckRun_(d, 'Auto-check'));
  // MB51 (Kim, 3 Dec, mockup https://claude.ai/artifact/HxLrZFzitJRxSPmMeD8VCw): yesterday's app IN / OUT vs MB51.
  const m = mbFileFor_(d);
  if (m && JSON.parse(prop_('SAP_MCK_' + d) || '{}').fileId !== m.id) { try { withCheckLock_(() => mbCheckRun_(d, 'Auto-check')); } catch (e) { console.log('MB51 check ' + d + ': ' + e.message); } }
  try { invRemind_(); } catch (e) { console.log('investigation reminder: ' + e.message); }
  sapCatchUp_(200000);
}
// Background catch-up (Kim, 4 Dec: "check at the background without user click, for all dates"): every day of the last 8
// that has a file but no check yet, or whose file or Setup changed since its check, is checked here. Runs from the
// 10-minute SAP Inbox trigger and the hourly trigger, and stops after `ms` so a run never times out.
function sapCatchUp_(ms) {
  if (!sapAuto_()) return;
  const t0 = Date.now(), st = sapSetupGet_(), sig = sapKeep_(st).join(','), props = PropertiesService.getScriptProperties();
  for (let i = 0; i <= 7 && Date.now() - t0 < ms; i++) {
    const d = fmt_(new Date(Date.now() - i * 864e5), 'yyyy-MM-dd');
    const f = prop_('SAP_F_mb52_' + d);
    if (f) { const c = JSON.parse(prop_('SAP_CHK_' + d) || '{}'), id = JSON.parse(f).id;
      if ((c.fileId !== id || (c.cmp || 'matsloc') !== st.cmp || (c.sig || '') !== sig) && prop_('SAP_CHK_SKIP_' + d) !== id + st.cmp + sig) {
        try { withCheckLock_(() => sapCheckRun_(d, 'Auto-check')); } catch (e) { props.setProperty('SAP_CHK_SKIP_' + d, id + st.cmp + sig); console.log('MB52 check ' + d + ': ' + e.message); } } }
    if (Date.now() - t0 >= ms) break;
    const m = mbFileFor_(d);
    if (m) { const c = JSON.parse(prop_('SAP_MCK_' + d) || '{}');
      if ((c.fileId !== m.id || (c.cmp || 'ref') !== st.mbcmp || (c.sig || '') !== sig) && prop_('SAP_MCK_SKIP_' + d) !== m.id + st.mbcmp + sig) {
        try { withCheckLock_(() => mbCheckRun_(d, 'Auto-check')); } catch (e) { props.setProperty('SAP_MCK_SKIP_' + d, m.id + st.mbcmp + sig); console.log('MB51 check ' + d + ': ' + e.message); } } }
  }
}
function sapCheckRun_(d, by) {
  const raw = prop_('SAP_F_mb52_' + d);
  if (!raw) fail_('BAD', 'No MB52 file for ' + d + ' yet.', 'មិនទាន់មានឯកសារ MB52 សម្រាប់ថ្ងៃ ' + d + '។');
  const meta = JSON.parse(raw), st = sapSetupGet_();
  let keep = sapKeep_(st), set = {};
  const inS = v => !keep.length || !!set[String(v == null ? '' : v).trim().toUpperCase()];
  const text = Utilities.ungzip(DriveApp.getFileById(meta.id).getBlob().setContentType('application/x-gzip')).getDataAsString('UTF-8').replace(/^﻿/, '');
  const rows = mb52Norm_(Utilities.parseCsv(text));
  const hr = rows.findIndex((r, i) => i < 15 && r.some(c => /^material$/i.test(String(c).trim())));
  if (hr < 0) fail_('BAD', 'The MB52 file has no Material column.');
  const H = rows[hr].map(h => String(h).trim()), col = re => H.findIndex(h => re.test(h));
  // Kim's 30-11 file is an MB5B-style export of one SLoc: Closing Stock and no SLoc column; the SLoc is in the file name ("MB52 1021 ...").
  const cM = col(/^material$/i), cS = col(/sloc|storage loc|^s\.?loc/i), cU = col(/uom|unit/i), cD = col(/desc/i);
  const cQ = [/unrestricted/i, /closing stock/i, /^quantity$|^qty$/i].map(col).find(i => i >= 0);
  const fname = String(meta.file || '').replace(/(20\d\d)[-_.]\d\d[-_.]\d\d|\d\d[-_.]\d\d[-_.](20\d\d)/g, ''), fm = fname.match(/\b(\d{4})\b/);
  const fileSloc = cS >= 0 ? '' : fm ? fm[1] : keep.length === 1 ? String(keep[0]) : '';
  if (cQ == null) fail_('BAD', 'The MB52 file needs an Unrestricted or Closing Stock column.');
  // Compare by Material only (Kim, 4 Dec): a file without any SLoc is still fine, every line counts.
  if (cS < 0 && !fileSloc && st.cmp !== 'mat') fail_('BAD', 'The MB52 file has no Storage Location column and no SLoc in its name. Put the SLoc in the file name (e.g. MB52 1021 ...) or set Compare by = Material only.');
  const noS = cS < 0 && !fileSloc;   // the SAP lines have no SLoc: take them all, the app side still keeps the Setup SLocs
  if (fileSloc) keep = [fileSloc];   // one-SLoc file: compare only that SLoc
  keep.forEach(x => { set[String(x).toUpperCase()] = 1; });
  const all = {};
  // Material only: one line per material (blank-SLoc app lines included); Material + SLoc: a blank app SLoc is its own SLoc.
  const byMat = st.cmp === 'mat', LV = byMat ? 'material' : SAP_LV;
  const slot = (m, sl) => { const k = (byMat ? m : m + '|' + sl).toUpperCase(); const x = all[k] || (all[k] = { key: k, material: m, sls: {}, desc: '', uom: '', digital: null, sap: null }); if (sl) x.sls[sl] = 1; return x; };
  const appIn = v => (byMat && !String(v == null ? '' : v).trim()) || inS(v);
  // App stock at the end of d = today's balance minus every movement after d (same as the browser's "Stock as of").
  const slocOf = v => String(v == null ? '' : v).trim();
  stock_('').forEach(l => { if (!appIn(l.sloc)) return; const x = slot(String(l.material).trim(), slocOf(l.sloc)); x.digital = rnd3_((x.digital || 0) + l.book); x.desc = x.desc || l.desc; x.uom = x.uom || l.uom; });
  objs_(SH.LED, LED_COLS).forEach(r => {
    if (!(String(r.Date) > d) || !appIn(r.SLOC)) return;
    const dq = num_(r.In) - num_(r.Out); if (!dq) return;
    const x = slot(String(r.Material).trim(), slocOf(r.SLOC)); x.digital = rnd3_((x.digital || 0) - dq); x.desc = x.desc || r.Description; x.uom = x.uom || r.UoM;
  });
  rows.slice(hr + 1).forEach(r => {
    const m = String(r[cM] == null ? '' : r[cM]).trim(), q = String(r[cQ] == null ? '' : r[cQ]).replace(/,/g, '').trim();
    const sl = cS >= 0 ? String(r[cS] == null ? '' : r[cS]).trim() : fileSloc;
    if (!m || q === '' || !isFinite(Number(q)) || !(noS || inS(sl))) return;
    const x = slot(m, sl); x.sap = rnd3_((x.sap || 0) + Number(q));
    if (!x.uom && cU >= 0) x.uom = String(r[cU]).trim();
    if (!x.desc && cD >= 0) x.desc = String(r[cD]).trim();
  });
  const pm = pm_();
  Object.keys(all).forEach(k => { all[k].sloc = Object.keys(all[k].sls).sort().join(', '); });
  const list = Object.keys(all).map(k => all[k]).filter(x => (x.digital || 0) !== 0 || (x.sap || 0) !== 0).map(x => {
    const v = rnd3_((x.digital || 0) - (x.sap || 0));
    if (!x.desc) x.desc = (pm[x.material.toUpperCase()] || {}).desc || '';
    return Object.assign(x, { variance: v, status: x.sap == null ? 'digital' : x.digital == null ? 'sap' : v === 0 ? 'match' : 'var' });
  });
  const open = {}; objs_(SH.VAR, VAR_COLS).forEach(c => { if (!isResolved_(c.Status)) open[c.Key] = String(c['First Seen'] || '-'); });
  const vars = list.filter(x => x.status !== 'match');
  vars.forEach(x => { const f = open[LV + ':' + x.key]; x.isNew = !f || f === d; });   // a re-run of the same day keeps "New"
  varSaveCore_(by, { file: 'Auto-check MB52', at: d, level: LV, lines: list.length, match: list.length - vars.length,
    matched: list.filter(x => x.status === 'match').map(x => x.key), rows: vars });
  // The day's lines (matches too) in Drive; the summary in a script property.
  const props = PropertiesService.getScriptProperties();
  const folder = DriveApp.getFolderById(props.getProperty('SC_FOLDER_ID'));
  const old = JSON.parse(props.getProperty('SAP_CHK_' + d) || '{}');
  const jf = sapSub_('mb52').createFile(Utilities.newBlob(JSON.stringify({ rows: list.map(x => ({ m: x.material, s: x.sloc, d: x.desc, u: x.uom, a: x.digital, p: x.sap, v: x.variance, st: x.status, n: x.isNew ? 1 : 0 })) }), 'application/json', 'SAP-check-' + d + '.json'));
  const trash = id => { if (id) { try { DriveApp.getFileById(id).setTrashed(true); } catch (e) { /* gone */ } } };
  trash(old.jsonId);
  const sum = { date: d, at: fmt_(new Date(), 'yyyy-MM-dd HH:mm'), by: by, fileId: meta.id, file: meta.file, jsonId: jf.getId(), lines: list.length, match: list.length - vars.length,
    vars: vars.length, newV: vars.filter(x => x.isNew).length, open: vars.filter(x => !x.isNew).length, slocs: keep.join(','), cmp: st.cmp, sig: sapKeep_(st).join(',') };
  props.setProperty('SAP_CHK_' + d, JSON.stringify(sum));
  const allP = props.getProperties(), mine = Object.keys(allP).filter(k => isDayKey_(k, 'SAP_CHK_')).sort();
  mine.slice(0, Math.max(0, mine.length - 62)).forEach(k => { trash(JSON.parse(allP[k] || '{}').jsonId); props.deleteProperty(k); });
  return sum;
}
// ---- MB51 daily auto-check (Kim, 3 Dec 2026, mockup https://claude.ai/artifact/HxLrZFzitJRxSPmMeD8VCw)
// The same rules as Movements › ⇄ MB51 in the browser (desk.js mbCompare), for one posting date: app IN / OUT / transfer lines
// grouped by Reference + Material + Batch (a transfer by Transfer ID), matched with MB51 Reference, Material Document, Purchase
// order or Order + Material (+ Batch). Results: ok / qty (qty differs) / app (not in SAP) / sap (not in app) / bin (bin move, fine).
const nref_ = v => String(v == null ? '' : v).trim().toUpperCase().replace(/^0+(?=\d)/, '');
function ndate_(v) {
  const s = String(v == null ? '' : v).trim(); let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
  if ((m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/))) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  return s.slice(0, 10);
}
// The MB51 file that holds posting date d: the file of that day, else the nearest later one (a file of several days).
function mbFileFor_(d) {
  const all = PropertiesService.getScriptProperties().getProperties();
  const ks = Object.keys(all).filter(k => k.indexOf('SAP_F_mb51_') === 0 && k.slice(11) >= d).sort();
  return ks.length ? JSON.parse(all[ks[0]]) : null;
}
function mbCheckRun_(d, by) {
  const meta = mbFileFor_(d);
  if (!meta) fail_('BAD', 'No MB51 file for ' + d + ' yet.', 'មិនទាន់មានឯកសារ MB51 សម្រាប់ថ្ងៃ ' + d + '។');
  const st = sapSetupGet_(), keep = sapKeep_(st), set = {};
  keep.forEach(x => { set[String(x).toUpperCase()] = 1; });
  const grid = mb51Norm_(Utilities.parseCsv(Utilities.ungzip(DriveApp.getFileById(meta.id).getBlob().setContentType('application/x-gzip')).getDataAsString('UTF-8').replace(/^﻿/, '')));
  const hr = grid.findIndex(r => r.some(c => /^material$/i.test(String(c).trim())) && r.some(c => /quantity|qty/i.test(String(c))));
  if (hr < 0) fail_('BAD', 'The MB51 file has no Material and Quantity columns.');
  const H = grid[hr].map(h => String(h).trim()), col = function () { for (let i = 0; i < arguments.length; i++) { const j = H.findIndex(h => arguments[i].test(h)); if (j >= 0) return j; } return -1; };
  const c = { mat: col(/^material$/i), batch: col(/^batch$/i), ref: col(/^reference$/i), doc: col(/^material document$/i), po: col(/^purchase order$/i), ord: col(/^order$/i),
    mvt: col(/^movement type$/i, /^mvt/i), date: col(/^posting date$/i), sloc: col(/^storage location$/i, /^sloc$/i), qty: col(/^quantity$/i, /^qty in unit of entry$/i, /quantity|qty/i),
    uom: col(/^base unit of measure$/i, /^unit of entry$/i, /uom|unit/i), desc: col(/^material description$/i, /desc/i) };
  const rows = grid.slice(hr + 1).map(r => {
    const g = k => (c[k] < 0 || r[c[k]] == null ? '' : String(r[c[k]]).trim());
    const q = Number(g('qty').replace(/,/g, '').replace(/^(.*)-$/, '-$1'));
    return { mat: g('mat'), batch: g('batch'), ref: g('ref'), doc: g('doc'), po: g('po'), ord: g('ord'), mvt: g('mvt'), date: ndate_(g('date')), sloc: g('sloc'), qty: isFinite(q) ? q : 0, uom: g('uom').toUpperCase(), desc: g('desc') };
  }).filter(r => r.mat);
  if (meta.date !== d && !rows.some(r => r.date <= d)) fail_('BAD', 'The MB51 file does not reach ' + d + ' yet.');
  const fileSloc = {}; rows.forEach(r => { if (r.sloc) fileSloc[r.sloc] = 1; });
  const hasSloc = Object.keys(fileSloc).length > 0, keepS = v => !keep.length || !!set[String(v || '').trim().toUpperCase()];
  const sap = rows.filter(r => r.date === d && !(hasSloc && !r.sloc) && keepS(r.sloc));   // a 641 / 643 line without SLoc = stock in transit: left out
  if (!sap.length && !rows.some(r => r.date >= d)) fail_('BAD', 'The MB51 file (' + meta.file + ') has no movements on or after ' + d + '.', 'ឯកសារ MB51 គ្មានចលនាថ្ងៃ ' + d + ' ទេ។');
  const led = objs_(SH.LED, LED_COLS), revd = {}; led.forEach(r => { if (r.Reverses) revd[r.Reverses] = 1; });
  const app = led.filter(r => String(r.Date) === d && /^(IN|OUT|TRANSFER OUT|TRANSFER IN)$/.test(r.Type) && !revd[r['Txn ID']] && (!r.SLOC || keepS(r.SLOC)));
  const out = [];
  if (st.mbcmp === 'mat') {
    // Product: each material's net quantity of the day, app IN − OUT vs the sum of its MB51 lines (no reference needed).
    const A = {}, P = {};
    app.forEach(r => { const m = String(r.Material).trim(), k = 'M|' + nref_(m);
      const g = A[k] || (A[k] = { m: m, d: r.Description, u: String(r.UoM || '').toUpperCase(), s: r.SLOC, bins: {}, types: {}, q: 0 });
      g.q = rnd3_(g.q + num_(r.In) - num_(r.Out)); if (r.Bin) g.bins[r.Bin] = 1; g.types[/^TRANSFER/.test(r.Type) ? 'TRANSFER' : r.Type] = 1; });
    sap.forEach(r => { const k = 'M|' + nref_(r.mat), g = P[k] || (P[k] = { m: r.mat, d: r.desc, u: r.uom, s: r.sloc, q: 0 }); g.q = rnd3_(g.q + r.qty); });
    const pmM = pm_();
    Object.keys(Object.assign({}, A, P)).forEach(k => { const a = A[k], p = P[k], v = rnd3_((a ? a.q : 0) - (p ? p.q : 0));
      out.push({ k: k, ref: '', m: (a || p).m, b: '', d: (a && a.d) || (p && p.d) || (pmM[String((a || p).m).toUpperCase()] || {}).desc || '', u: (a && a.u) || (p && p.u) || '', s: (a && a.s) || (p && p.s) || '',
        bin: a ? Object.keys(a.bins).join(', ') : '', t: a ? Object.keys(a.types).join(', ') : (p.q >= 0 ? 'IN' : 'OUT'), a: a ? a.q : null, p: p ? p.q : null, v: v,
        r: !v ? (a && p ? 'ok' : a ? 'bin' : 'ok') : !a ? 'sap' : !p ? 'app' : 'qty' }); });
  } else {
  const ag = {};
  app.forEach(r => { const tr = /^TRANSFER/.test(r.Type), tin = r.Type === 'TRANSFER IN';
    const k = tr ? (tin ? 'TRI|' : 'TR|') + [nref_(r['Transfer ID'] || r['Txn ID']), nref_(r.Material), nref_(r.Batch)].join('|') : [nref_(r.Reference), nref_(r.Material), nref_(r.Batch)].join('|');
    const g = ag[k] || (ag[k] = { tr: tr, ref: String((tr ? '' : r.Reference) || ''), disp: String(r.Reference || r['Transfer ID'] || ''), material: r.Material, batch: r.Batch, desc: r.Description, uom: String(r.UoM || '').toUpperCase(), bins: {}, sloc: r.SLOC, qty: 0, types: {} });
    g.qty = rnd3_(g.qty + num_(r.In) - num_(r.Out)); if (r.Bin) g.bins[r.Bin] = 1; g.types[tr ? 'TRANSFER' : r.Type] = 1; });
  const ix = {}, ixm = {}, add = (o, k, i) => { (o[k] = o[k] || []).push(i); };
  sap.forEach((r, i) => { const vs = {}; [r.ref, r.doc, r.po, r.ord].map(nref_).filter(Boolean).forEach(v => { vs[v] = 1; });
    Object.keys(vs).forEach(v => { add(ix, [v, nref_(r.mat), nref_(r.batch)].join('|'), i); add(ixm, v + '|' + nref_(r.mat), i); }); });
  const used = {};
  const sapQ = ids => rnd3_(ids.reduce((a, i) => a + sap[i].qty, 0));
  Object.keys(ag).forEach(k => {
    const g = ag[k], r0 = nref_(g.ref), m0 = nref_(g.material);
    let ids = r0 ? (ix[[r0, m0, nref_(g.batch)].join('|')] || []).filter(i => !used[i]) : [];
    if (!ids.length && r0) ids = (ixm[r0 + '|' + m0] || []).filter(i => !used[i]);
    const base = { k: k, ref: g.tr ? g.disp : g.ref, m: g.material, b: g.batch, d: g.desc, u: g.uom, s: g.sloc, bin: Object.keys(g.bins).join(', '), t: Object.keys(g.types).join(', '), a: g.qty };
    if (!ids.length) { out.push(Object.assign(base, { p: null, v: g.tr ? 0 : g.qty, r: g.tr ? 'bin' : 'app' })); return; }
    ids.forEach(i => { used[i] = 1; });
    const q = sapQ(ids), v = rnd3_(g.qty - q);
    out.push(Object.assign(base, { p: q, v: v, r: v ? 'qty' : 'ok', s: g.sloc || sap[ids[0]].sloc, u: g.uom || sap[ids[0]].uom }));
  });
  const rest = {};
  sap.forEach((r, i) => { if (used[i]) return; const k = [nref_(r.ref || r.doc), nref_(r.mat), nref_(r.batch)].join('|'); (rest[k] = rest[k] || []).push(i); });
  const pm = pm_();
  Object.keys(rest).forEach(k => { const L = rest[k].map(i => sap[i]), q = sapQ(rest[k]);
    out.push({ k: k, ref: L[0].ref || L[0].doc, m: L[0].mat, b: L[0].batch, d: L[0].desc || (pm[String(L[0].mat).toUpperCase()] || {}).desc || '', u: L[0].uom, s: L[0].sloc, bin: '',
      t: /^3[0-2]\d$/.test(String(L[0].mvt)) ? 'TRANSFER' : q >= 0 ? 'IN' : 'OUT', a: null, p: q, v: rnd3_(-q), r: 'sap' }); });
  }
  const open = {}; objs_(SH.VAR, VAR_COLS).forEach(x => { if (!isResolved_(x.Status)) open[x.Key] = String(x['First Seen'] || '-'); });
  const bad = out.filter(x => x.r === 'qty' || x.r === 'app' || x.r === 'sap');
  bad.forEach(x => { const f = open['mb51:' + String(x.k).toUpperCase()]; x.n = !f || f === d ? 1 : 0; });
  const RL = { qty: 'Qty different', app: 'Only in app', sap: 'Only in SAP' };
  varSaveCore_(by, { file: 'Auto-check MB51', at: d, level: 'mb51', lines: out.length, match: out.length - bad.length, matched: out.filter(x => x.r === 'ok').map(x => x.k),
    rows: bad.map(x => ({ key: x.k, bin: x.bin, material: x.m, batch: x.b, sloc: x.s, desc: x.d, uom: x.u, digital: x.a, sap: x.p, variance: x.v, status: RL[x.r] })) });
  const props = PropertiesService.getScriptProperties(), folder = DriveApp.getFolderById(props.getProperty('SC_FOLDER_ID'));
  const old = JSON.parse(props.getProperty('SAP_MCK_' + d) || '{}');
  const jf = sapSub_('mb51').createFile(Utilities.newBlob(JSON.stringify({ rows: out }), 'application/json', 'MB51-check-' + d + '.json'));
  const trash = id => { if (id) { try { DriveApp.getFileById(id).setTrashed(true); } catch (e) { /* gone */ } } };
  trash(old.jsonId);
  const cnt = r => out.filter(x => x.r === r).length;
  const sum = { date: d, at: fmt_(new Date(), 'yyyy-MM-dd HH:mm'), by: by, fileId: meta.id, file: meta.file, jsonId: jf.getId(), lines: out.length, match: cnt('ok') + cnt('bin'),
    vars: bad.length, newV: bad.filter(x => x.n).length, open: bad.filter(x => !x.n).length, app: cnt('app'), sap: cnt('sap'), qty: cnt('qty'), slocs: keep.join(','), cmp: st.mbcmp, sig: sapKeep_(st).join(',') };
  props.setProperty('SAP_MCK_' + d, JSON.stringify(sum));
  const allP = props.getProperties(), mine = Object.keys(allP).filter(k => isDayKey_(k, 'SAP_MCK_')).sort();
  mine.slice(0, Math.max(0, mine.length - 62)).forEach(k => { trash(JSON.parse(allP[k] || '{}').jsonId); props.deleteProperty(k); });
  return sum;
}
// ---------------------------------------------------------------- MB51 compare (Kim, 4 Dec 2026, mockup https://claude.ai/artifact/4tdQ3KmHoYEc26tm5AbCRE)
// Pick a stored MB51 file + a day + Compare by (Product / Product + Bin, switched in the browser). Google reads the file and the
// ledger and sends back one small line per material (app IN / OUT, MB51 IN / OUT, app bins). Nothing is saved; no auto-check.
function mbRead_(meta) {
  const grid = mb51Norm_(Utilities.parseCsv(Utilities.ungzip(DriveApp.getFileById(meta.id).getBlob().setContentType('application/x-gzip')).getDataAsString('UTF-8').replace(/^﻿/, '')));
  const hr = grid.findIndex(r => r.some(c => /^material$/i.test(String(c).trim())) && r.some(c => /quantity|qty/i.test(String(c))));
  if (hr < 0) fail_('BAD', 'The MB51 file has no Material and Quantity columns.');
  const H = grid[hr].map(h => String(h).trim()), col = function () { for (let i = 0; i < arguments.length; i++) { const j = H.findIndex(h => arguments[i].test(h)); if (j >= 0) return j; } return -1; };
  const c = { mat: col(/^material$/i), date: col(/^posting date$/i), sloc: col(/^storage location$/i, /^sloc$/i), qty: col(/^quantity$/i, /^qty in unit of entry$/i, /quantity|qty/i),
    uom: col(/^base unit of measure$/i, /^unit of entry$/i, /uom|unit/i), desc: col(/^material description$/i, /desc/i) };
  return grid.slice(hr + 1).map(r => {
    const g = k => (c[k] < 0 || r[c[k]] == null ? '' : String(r[c[k]]).trim());
    const q = Number(g('qty').replace(/,/g, '').replace(/^(.*)-$/, '-$1'));
    return { mat: g('mat'), date: ndate_(g('date')), sloc: g('sloc'), qty: isFinite(q) ? q : 0, uom: g('uom').toUpperCase(), desc: g('desc') };
  }).filter(r => r.mat);
}
function mbCompare_(user, p) {
  counter_(user);
  const t0 = Date.now(), props = PropertiesService.getScriptProperties(), all = props.getProperties();
  const keys = Object.keys(all).filter(k => k.indexOf('SAP_F_mb51_') === 0).sort().reverse();
  const pub = k => { const m = JSON.parse(all[k]); return { date: k.slice(11), file: m.file || '', from: m.from || '', to: m.to || '' }; };
  const files = keys.map(pub), out = { files: files };
  if (!keys.length || p.list) return out;
  const fk = /^\d{4}-\d{2}-\d{2}$/.test(String(p.file || '')) && all['SAP_F_mb51_' + p.file] ? 'SAP_F_mb51_' + p.file : keys[0];
  const meta = JSON.parse(all[fk]), st = sapSetupGet_(), keep = sapKeep_(st), set = {};
  keep.forEach(x => { set[String(x).toUpperCase()] = 1; });
  let d = /^\d{4}-\d{2}-\d{2}$/.test(String(p.date || '')) ? String(p.date) : '';
  const ck = 'MBC2|' + meta.id + '|' + d + '|' + keep.join(','), cache = CacheService.getScriptCache();
  const old = d && d < fmt_(new Date(Date.now() - 2 * 864e5), 'yyyy-MM-dd') && !p.fresh ? cache.get(ck) : null;
  if (old) return Object.assign(JSON.parse(old), { files: files, cached: true });
  const rows = mbRead_(meta), dset = {};
  rows.forEach(r => { if (r.date) dset[r.date] = 1; });
  const days = Object.keys(dset).sort();
  if (days.length && (meta.from !== days[0] || meta.to !== days[days.length - 1])) {   // remember the days the file covers (for the file list)
    meta.from = days[0]; meta.to = days[days.length - 1]; props.setProperty(fk, JSON.stringify(meta));
    files.forEach(f => { if ('SAP_F_mb51_' + f.date === fk) { f.from = meta.from; f.to = meta.to; } });
  }
  if (!d || !dset[d]) d = d && days.length ? (days.filter(x => x <= d).pop() || days[0]) : days[days.length - 1] || '';
  const hasSloc = rows.some(r => r.sloc), keepS = v => !keep.length || !!set[String(v || '').trim().toUpperCase()];
  const sap = rows.filter(r => r.date === d && !(hasSloc && !r.sloc) && keepS(r.sloc));   // 641 / 643 lines without SLoc = in transit: left out
  const led = objs_(SH.LED, LED_COLS), revd = {}; led.forEach(r => { if (r.Reverses) revd[r.Reverses] = 1; });
  const app = led.filter(r => String(r.Date) === d && /^(IN|OUT|TRANSFER OUT|TRANSFER IN)$/.test(r.Type) && !revd[r['Txn ID']] && (!r.SLOC || keepS(r.SLOC)));
  const G = {}, pm = pm_();
  const get = (m, desc, u, sl) => { const k = nref_(m); return G[k] || (G[k] = { m: String(m).trim(), d: desc || '', u: u || '', s: sl || '', ai: 0, ao: 0, pi: 0, po: 0, na: 0, np: 0, bins: {}, tr: {} }); };
  app.forEach(r => {
    const g = get(r.Material, r.Description, String(r.UoM || '').toUpperCase(), r.SLOC), qi = num_(r.In), qo = num_(r.Out), tr = /^TRANSFER/.test(r.Type);
    const b = g.bins[r.Bin || '—'] || (g.bins[r.Bin || '—'] = [0, 0, 0]);
    b[0] = rnd3_(b[0] + qi); b[1] = rnd3_(b[1] - qo); if (tr) b[2] = 1;
    if (tr) { const k = String(r.SLOC || ''); g.tr[k] = rnd3_((g.tr[k] || 0) + qi - qo); } else { g.ai = rnd3_(g.ai + qi); g.ao = rnd3_(g.ao - qo); }
    g.na++; if (!g.d) g.d = r.Description; if (!g.u) g.u = String(r.UoM || '').toUpperCase();
  });
  // A transfer inside one SLoc is a bin move (no MB51 line); only what leaves or enters a SLoc counts.
  Object.keys(G).forEach(k => { const g = G[k]; Object.keys(g.tr).forEach(s => { const v = g.tr[s]; if (v > 0) g.ai = rnd3_(g.ai + v); else g.ao = rnd3_(g.ao + v); }); });
  sap.forEach(r => { const g = get(r.mat, r.desc, r.uom, r.sloc); if (r.qty >= 0) g.pi = rnd3_(g.pi + r.qty); else g.po = rnd3_(g.po + r.qty); g.np++;
    if (!g.u) g.u = r.uom; if (!g.s) g.s = r.sloc; });
  out.rows = Object.keys(G).map(k => { const g = G[k], v = rnd3_(g.ai + g.ao - g.pi - g.po), onlyBins = g.na && !g.ai && !g.ao;
    return { m: g.m, d: g.d || (pm[g.m.toUpperCase()] || {}).desc || '', u: g.u, s: g.s, ai: g.ai, ao: g.ao, pi: g.pi, po: g.po, v: v,
      r: !g.np && onlyBins ? 'bin' : !v ? 'ok' : !g.np ? 'app' : !g.na ? 'sap' : 'qty',
      bins: Object.keys(g.bins).sort().map(b => [b].concat(g.bins[b])) }; });
  Object.assign(out, { file: pub(fk), date: d, days: days, slocs: keep.join(', '), ms: Date.now() - t0 });
  out.file.from = meta.from || ''; out.file.to = meta.to || '';
  const js = JSON.stringify(out);
  if (js.length < 95000) { try { cache.put('MBC2|' + meta.id + '|' + d + '|' + keep.join(','), js, 21600); } catch (e) { /* too big */ } }
  return out;
}
function sapCheckRunNow_(user, p) {
  const who = counter_(user);
  if (!who.admin) fail_('AUTH', 'Only admins can run the check.', 'មានតែអ្នកគ្រប់គ្រងទេ ដែលអាចដំណើរការបាន។');
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(p.date || '')) ? String(p.date) : fmt_(new Date(Date.now() - 864e5), 'yyyy-MM-dd');
  withCheckLock_(() => (p.kind === 'mb51' ? mbCheckRun_ : sapCheckRun_)(d, name_(who, user)));
  return sapCheck_(user, { date: d, kind: p.kind });
}
// The SAP check screen: the last 14 checks, the MB52 dates in, and the lines of one day with the case's reason / times seen.
// Only SAP_CHK_<yyyy-mm-dd> keys: SAP_CHK_SKIP_<date> (plain text, not JSON) broke the screen (Kim, 5 Dec).
const isDayKey_ = (k, pre) => k.indexOf(pre) === 0 && /^\d{4}-\d{2}-\d{2}$/.test(k.slice(pre.length));
function sapCheck_(user, p) {
  const who = counter_(user), see = seeFn_(who), all = PropertiesService.getScriptProperties().getProperties();
  const mb = p.kind === 'mb51', pre = mb ? 'SAP_MCK_' : 'SAP_CHK_'; let lv = mb ? 'mb51' : SAP_LV;
  const pub = s => { const o = Object.assign({}, s); delete o.fileId; delete o.jsonId; return o; };
  const days = Object.keys(all).filter(k => isDayKey_(k, pre)).sort().reverse().slice(0, 14).map(k => JSON.parse(all[k]));
  const files = Object.keys(all).filter(k => k.indexOf(mb ? 'SAP_F_mb51_' : 'SAP_F_mb52_') === 0).map(k => k.slice(11)).sort().reverse().slice(0, 14);
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(p.date || '')) ? String(p.date) : (days[0] ? days[0].date : '');
  const out = { days: days.map(pub), files: files, setup: sapSetupGet_(), admin: !!who.admin, date: d };
  const s = d && all[pre + d] ? JSON.parse(all[pre + d]) : null;
  if (s) {
    const byMat = !mb && s.cmp === 'mat'; if (byMat) lv = 'material';
    let j = { rows: [] }; try { j = JSON.parse(DriveApp.getFileById(s.jsonId).getBlob().getDataAsString('UTF-8')); } catch (e) { /* file gone */ }
    const cases = {};
    objs_(SH.VAR, VAR_COLS).forEach(c => { if (String(c.Key).indexOf(lv + ':') === 0 && (!cases[c.Key] || !isResolved_(c.Status))) cases[c.Key] = c; });
    out.day = Object.assign(pub(s), { rows: j.rows.filter(r => !see || see(r.m, r.bin || "", r.s)).map(r => {
      const c = r.st === 'match' || r.r === 'ok' || r.r === 'bin' ? null : cases[lv + ':' + (mb ? String(r.k) : byMat ? r.m : r.m + '|' + r.s).toUpperCase()];
      return c ? Object.assign(r, { id: c['Case ID'], reason: c.Reason, times: c.Times, first: c['First Seen'], status: c.Status }) : r; }) });
  }
  return out;
}

// ---------------------------------------------------------------- Daily Stock Movement Report email (Kim, 2 Dec 2026)
// People to pick = active rows of the one user list that have an email. The report HTML from the browser is turned into a PDF here
// and sent with the summary message. Sent from the script owner's Gmail as "iSteel Stock Count", replies go to the sender.
function mailPeople_(user) {
  counter_(user);
  const sh = SpreadsheetApp.openById(prop_('USERS_SHEET_ID')).getSheetByName('Users');
  if (!sh || sh.getLastRow() < 2) return [];
  const v = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues(), head = v[0].map(h => String(h).trim());
  const e = head.indexOf('Email'), n = head.indexOf('Name'), a = head.indexOf('Active');
  if (e < 0) return [];
  return v.slice(1).filter(r => /@/.test(String(r[e])) && (a < 0 || yes_(r[a])))
    .map(r => ({ name: n >= 0 ? String(r[n]).trim() : '', email: String(r[e]).trim().toLowerCase() }));
}
function mailReport_(user, p) {
  const who = counter_(user);
  const ok = x => /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(x);
  const list = v => (Array.isArray(v) ? v : String(v || '').split(/[,;]/)).map(x => String(x).trim().toLowerCase()).filter(Boolean);
  const to = list(p.to), cc = list(p.cc);
  if (!to.length) fail_('BAD', 'Add at least one email in To.', 'សូមបញ្ចូលអ៊ីមែលយ៉ាងហោចណាស់មួយ។');
  const bad = to.concat(cc).filter(x => !ok(x));
  if (bad.length) fail_('BAD', 'Not an email: ' + bad.join(', '), 'អ៊ីមែលមិនត្រឹមត្រូវ៖ ' + bad.join(', '));
  if (to.length + cc.length > 30) fail_('BAD', 'Too many people (max 30).', 'ច្រើនពេក (អតិបរមា ៣០)។');
  if (MailApp.getRemainingDailyQuota() < to.length + cc.length) fail_('BUSY', 'The daily email limit is used up. Try tomorrow.', 'អស់កូតាអ៊ីមែលសម្រាប់ថ្ងៃនេះ។');
  const subject = clip_(p.subject, 200) || 'Daily Stock Movement Report';
  const pdf = reportPdf_(p);
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const lines = String(p.body || '').slice(0, 20000).split(/\r?\n/);
  const bold = h => h.replace(/\*\*([^*]+?)\*\*/g, '<b>$1</b>');   // **text** = bold (Kim, 9 Dec)
  const bodyHtml = lines.map((l, i) => (/^\s*[-•]\s+/.test(l) ? '&nbsp;&nbsp;• ' + bold(esc(l.replace(/^\s*[-•]\s+/, ''))) : mailHead_(lines, i) ? '<b>' + esc(l.replace(/\*\*/g, '')) + '</b>' : bold(esc(l)))).join('<br>');
  const htmlBody = '<div style="font-family:Arial,sans-serif;font-size:14px;color:#14213d;max-width:680px">'
    + '<div style="background:#011e41;color:#fff;padding:10px 14px;border-radius:8px 8px 0 0;font-weight:bold">ISI <span style="color:#61cbf4">STEEL</span> · Daily Stock Movement</div>'
    + '<div style="border:1px solid #dde3ea;border-top:0;border-radius:0 0 8px 8px;padding:14px;line-height:1.6">' + bodyHtml + '</div></div>';
  MailApp.sendEmail({ to: to.join(','), cc: cc.join(','), subject: subject, body: lines.join('\n').replace(/\*\*/g, ''), htmlBody: htmlBody, attachments: [pdf],
    name: 'iSteel Stock Count (' + name_(who, user) + ')', replyTo: user.email });
  return { sent: to.length + cc.length, file: pdf.getName() };
}
// A heading of the email message (Kim, 7 Dec: "Summary" and "Needs attention" in bold): a short line, not a "- " line, followed by "- " lines.
function mailHead_(lines, i) {
  const l = String(lines[i] || '').trim();
  if (!l || l.length > 40 || /^[-•]/.test(l) || /,$/.test(l)) return false;
  for (let j = i + 1; j < lines.length; j++) { const n = String(lines[j]).trim(); if (n) return /^[-•]\s/.test(n); }
  return false;
}
function reportPdf_(p) {
  const fname = (clip_(p.filename, 120) || 'Daily Stock Movement Report').replace(/[\\/:*?"<>|]/g, '-').replace(/\.pdf$/i, '') + '.pdf';
  const html = String(p.html || '');
  if (!html || html.length > 3000000) fail_('BAD', 'The report is empty or too big.', 'របាយការណ៍ទទេ ឬធំពេក។');
  return Utilities.newBlob(html, 'text/html', 'report.html').getAs('application/pdf').setName(fname);
}
// Open in Outlook (Kim, 7 Dec, same as Inbound): only makes the PDF and hands it back; the browser opens the Outlook draft.
function mailDraft_(user, p) {
  counter_(user);
  const pdf = reportPdf_(p);
  return { file: pdf.getName(), pdf: Utilities.base64Encode(pdf.getBytes()) };
}

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function fail_(code, en, kh) { throw new Error(code + ': ' + en + (kh ? ' || ' + kh : '')); }
const prop_ = k => PropertiesService.getScriptProperties().getProperty(k) || '';
const fmt_ = (d, f) => Utilities.formatDate(d, TZ, f);
const yes_ = v => /^(yes|y|true|1|✓)$/i.test(String(v == null ? '' : v).trim());
const clip_ = (v, n) => String(v == null ? '' : v).trim().slice(0, n || 200);
const ss_ = () => SpreadsheetApp.getActive();

/** SAP checks only read stock and write the Variance Log. A long one (a big MB52 / MB51 file) must not block people's saves, so it has its OWN lock. */
function withCheckLock_(fn) {
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(28000)) fail_('BUSY', 'Another SAP check is running. Please try again in a minute.', 'កំពុងមានការត្រួតពិនិត្យ SAP មួយទៀត។ សូមព្យាយាមម្តងទៀតក្នុងមួយនាទី។');
  try { return fn(); } finally { lock.releaseLock(); }
}
function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(28000)) fail_('BUSY', 'Many people are saving at once. Please try again.', 'មានអ្នករក្សាទុកច្រើនពេក។ សូមព្យាយាមម្តងទៀត។');
  // The writes are committed before the next person's save starts, so two saves cannot land on the same rows.
  try { return fn(); } finally { try { SpreadsheetApp.flush(); } finally { lock.releaseLock(); } }
}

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
const MD_MAP_ = { 'Bin Master': 'Bin', 'Product Master': 'Product' };
function mdOf_(name) { return MD_MAP_[name] ? mdTab_(MD_MAP_[name]) : null; }

function sheet_(name, cols, seed) {
  const ss = ss_();
  let sh = mdOf_(name) || ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold').setBackground('#011e41').setFontColor('#ffffff');
    sh.setFrozenRows(1);
    sh.getRange(1, 1, sh.getMaxRows(), cols.length).setNumberFormat('@');   // plain text: bin codes stay as typed
    if (seed && seed.length) sh.getRange(2, 1, seed.length, cols.length).setValues(seed);
  }
  return sh;
}
function objs_(name, cols) {
  const sh = sheet_(name, cols);
  if (sh.getLastRow() < 2) return [];
  const v = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getDisplayValues();
  const head = v[0].map(h => String(h).trim());
  return v.slice(1).map(r => { const o = {}; head.forEach((h, i) => { o[h] = String(r[i] == null ? '' : r[i]).trim(); }); return o; });
}

// Only the newest n rows of a tab (Kim, 21 Dec 2026: the first screen took a minute; the home numbers need only the tail of the
// ledger and the counts history). Same object shape as objs_.
function objsTail_(name, cols, n) {
  const sh = sheet_(name, cols), last = sh.getLastRow();
  if (last < 2) return [];
  const nc = sh.getLastColumn(), head = sh.getRange(1, 1, 1, nc).getDisplayValues()[0].map(h => String(h).trim());
  const take = Math.min(n, last - 1), v = sh.getRange(last - take + 1, 1, take, nc).getDisplayValues();
  return v.map(r => { const o = {}; head.forEach((h, i) => { o[h] = String(r[i] == null ? '' : r[i]).trim(); }); return o; });
}

// ---------------------------------------------------------------- setup (run once from the editor)
/** Adds the tabs and the Drive folder. Safe to run again. */
function setup() {
  sheet_(SH.BIN, BIN_COLS);
  sheet_(SH.STK, STK_COLS);
  sheet_(SH.CNT, CNT_COLS);
  sheet_(SH.SET, SET_COLS, SET_SEED);
  sheet_(SH.LED, LED_COLS);
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('SC_FOLDER_ID')) props.setProperty('SC_FOLDER_ID', DriveApp.createFolder('Stock Count Photos').getId());
  const first = ss_().getSheets()[0];
  if (first && !Object.values(SH).includes(first.getName()) && first.getLastRow() === 0) ss_().deleteSheet(first);
  const notes = [];
  ['GOOGLE_CLIENT_ID', 'SESSION_SECRET', 'USERS_SHEET_ID'].forEach(k => { if (!prop_(k)) notes.push('Add ' + k + ' in Script properties.'); });
  notes.push('Tick ' + APP_COL + ' for each counter in the Users tab (Fuel Refill sheet).');
  notes.push('Then: Deploy > New deployment > Web app, Execute as Me, Who has access Anyone.');
  const msg = notes.join('\n');
  console.log(msg);
  return msg;
}

/** Run once from the editor to allow saving photos to Drive and sending the report email. */
function authorize() {
  const f = DriveApp.createFolder('permission check');
  f.setTrashed(true);
  Logger.log('Emails left today: ' + MailApp.getRemainingDailyQuota());   // asks for the send-email permission (report email, 2 Dec 2026)
  sapTrigger_();   // daily SAP auto-check (3 Dec 2026): asks for the triggers permission and starts the hourly check
  Logger.log('OK');
}

// ---------------------------------------------------------------- sign-in (same sessions as the other iSteel apps)
const SESSION_DAYS = 30, SESSION_RENEW_DAYS = 15;
const b64url_ = data => Utilities.base64EncodeWebSafe(data).replace(/=+$/, '');
const b64urlText_ = s => Utilities.newBlob(Utilities.base64DecodeWebSafe(s + '==='.slice((s.length + 3) % 4))).getDataAsString();
const SESSION_HEAD = () => b64url_(JSON.stringify({ alg: 'HS256', typ: 'STEEL' }));
const sessionSig_ = t => b64url_(Utilities.computeHmacSha256Signature(t, prop_('SESSION_SECRET')));
const AUTH_MSG = ['Sign-in expired. Please sign in again.', 'ការចូលបានផុតកំណត់។ សូមចូលម្តងទៀត។'];

function makeSession_(email) {
  if (!prop_('SESSION_SECRET')) return null;
  const now = Math.floor(Date.now() / 1000);
  const body = b64url_(Utilities.newBlob(JSON.stringify({ email: email, iat: now, exp: now + SESSION_DAYS * 86400 })).getBytes());
  return SESSION_HEAD() + '.' + body + '.' + sessionSig_(SESSION_HEAD() + '.' + body);
}
function readSession_(token) {
  const parts = String(token).split('.');
  if (parts.length !== 3 || parts[0] !== SESSION_HEAD() || !prop_('SESSION_SECRET')) return null;
  if (sessionSig_(parts[0] + '.' + parts[1]) !== parts[2]) fail_('AUTH', AUTH_MSG[0], AUTH_MSG[1]);
  const b = JSON.parse(b64urlText_(parts[1]));
  if (!(b.exp * 1000 > Date.now())) fail_('AUTH', AUTH_MSG[0], AUTH_MSG[1]);
  return { email: String(b.email).toLowerCase(), exp: b.exp };
}
function verifyGoogle_(token) {
  const cache = CacheService.getScriptCache();
  const key = 'tok_' + b64url_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token));
  const hit = cache.get(key);
  if (hit) return hit;
  const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(token), { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) fail_('AUTH', AUTH_MSG[0], AUTH_MSG[1]);
  const info = JSON.parse(res.getContentText());
  if (!prop_('GOOGLE_CLIENT_ID') || info.aud !== prop_('GOOGLE_CLIENT_ID')) fail_('AUTH', 'Sign-in is not set up for this app.', 'ការចូលមិនទាន់រៀបចំសម្រាប់កម្មវិធីនេះ។');
  if (String(info.email_verified) !== 'true') fail_('AUTH', 'Google email is not verified.');
  const email = String(info.email).toLowerCase();
  const left = Number(info.exp) - Math.floor(Date.now() / 1000);
  if (left > 60) cache.put(key, email, Math.min(left - 30, 3000));
  return email;
}

function authenticate_(token) {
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
  return { email: email, session: session };
}

// Access = the one user list: the Users tab of the Fuel Refill sheet (USERS_SHEET_ID), same as Inbound.
// Active = Yes and the ការរាប់ស្តុក tick box ticked (admins always). Admin role = Role contains "admin".
const APP_COL = 'ការរាប់ស្តុក';
// The person's name for sheet rows (Kim, 14 Nov: no emails on screen); the part before @ when Users has no name.
const name_ = (who, user) => (who && who.Name && who.Name.indexOf('@') < 0 ? who.Name : String(user.email).split('@')[0]);

function counter_(user) {
  const cache = CacheService.getScriptCache(), ck = 'who_' + user.email;
  const hit = cache.get(ck);
  if (hit) return JSON.parse(hit);
  const who = counterLookup_(user);
  cache.put(ck, JSON.stringify(who), 600);   // 10 min: a new tick in Users shows within 10 minutes
  return who;
}
function counterLookup_(user) {
  const id = prop_('USERS_SHEET_ID');
  if (!id) fail_('SETUP', 'USERS_SHEET_ID is missing in Script properties.');
  const sh = SpreadsheetApp.openById(id).getSheetByName('Users');
  const v = sh && sh.getLastRow() > 1 ? sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues() : [[]];
  const head = v[0].map(h => String(h).trim());
  const c = n => head.indexOf(n);
  const e = c('Email'), n = c('Name'), r = c('Role'), a = c('Active'), tick = c(APP_COL), cat = c('Stock Categories'), c2 = c('Material Group L2'), c3 = c('Material Group L3'), cw = c('Inbound Warehouse');
  const row = v.slice(1).find(x => e >= 0 && String(x[e]).trim().toLowerCase() === user.email);
  const admin = !!row && r >= 0 && /admin/i.test(String(row[r]));
  const ok = !!row && (a < 0 || yes_(row[a])) && (admin || (tick >= 0 && yes_(row[tick])));
  if (!ok) fail_('NOACCESS', 'Your account is not allowed to count yet. Ask Kim to tick ' + APP_COL + ' in Users.',
    'គណនីរបស់អ្នកមិនទាន់មានសិទ្ធិរាប់ស្តុកទេ។ សូមស្នើអ្នកគ្រប់គ្រងធីក ' + APP_COL + ' ក្នុង Users។');
  const role = r >= 0 ? String(row[r]).trim() : '';
  // Stock access (Kim, 27 Nov 2026): "Stock Categories" = Material Group names this person may see; blank = all.
  // Since 28 Nov 2026 the Users screen saves Material Group L2 names; older L4 names still work.
  const list = k => (k >= 0 ? String(row[k] || '').split(',').map(x => x.trim()).filter(Boolean) : []);
  // Since 6 Dec 2026: Material Group L2 / L3 and WH Group (copied as "Inbound Warehouse"; All = every warehouse).
  const wh = list(cw);
  const fn = ['Full Name', 'English Name', 'Name (English)'].map(c).find(i => i >= 0);   // Kim, 7 Dec: report "Prepared by" = full name in English
  return { Name: n >= 0 ? String(row[n]).trim() : user.email, FullName: fn != null ? String(row[fn] || '').trim() : '', admin: admin, role: role, supervisor: /supervisor/i.test(role), cats: list(cat),
    l2: list(c2), l3: list(c3), wh: wh.indexOf('All') >= 0 ? [] : wh, menusOff: list(c('Hidden Menus')) };
}
// null = sees everything; else (material, bin, sloc) → true when the person may see that line (Kim, 6 Dec 2026):
// product: its Material Group L2 or L3 is ticked (or an older Stock Categories name: "L1 > L2", L2 or L4); none ticked = all;
// warehouse: the bin's WH Group (Bin tab), else the SLoc's WH Group (Warehouse tab), is one of theirs; none = all.
// A line whose bin and SLoc belong to no WH Group is hidden from someone limited to warehouses. Without bin and SLoc
// (the product list) only the product rule counts. see.bin(code) says whether a bin is theirs.
// Kim, 22 Dec 2026: for now every person sees every bin, batch and stock line. Set to false to bring back the WH Group + product-group limits.
const ACCESS_OPEN_ = true;
function seeFn_(who) {
  if (!who || ACCESS_OPEN_) return null;
  const lo = a => { const o = {}; (a || []).forEach(x => { o[String(x).trim().toLowerCase()] = 1; }); return o; };
  const cats = lo(who.cats), l2 = lo(who.l2), l3 = lo(who.l3), wh = lo(who.wh);
  const anyP = Object.keys(cats).length + Object.keys(l2).length + Object.keys(l3).length > 0, anyW = Object.keys(wh).length > 0;
  if (!anyP && !anyW) return null;
  const map = anyW ? whMap_() : null;
  // Kim, 6 Dec 2026: the Warehouse tab has tick-box columns named by a Material Group (L1, L2 or L3 name, any mix). A person
  // with a WH Group and no L2 / L3 of their own sees, in each warehouse, only products whose group is ticked for it: at each
  // level that has a tick the product must match one. A WH Group with nothing ticked = all products.
  const byWh = anyW && !anyP;
  const pm = anyP || byWh ? pm_() : {};
  // Each ticked box is a rule like { '2': 'structural', '3': 'fg-pipe' } (banner row above the headers = its L2). A product
  // passes when it matches every level of at least one ticked rule of that WH Group.
  const tk = g => (map && map.tk[String(g || '').toLowerCase()]) || null;
  const keep = (t, mat) => { if (!t || !t.length || ungrouped(mat)) return true; const m = pm[String(mat || '').trim().toUpperCase()] || {};
    // Kim, 22 Dec 2026: a product whose groups have NO tick column anywhere (e.g. beams) is not limited by the ticks, so its stock is not hidden
    if (map && map.known && !['1', '2', '3'].some(n => map.known[n + ':' + String(m['group' + n] || '').trim().toLowerCase()])) return true;
    return t.some(rule => Object.keys(rule).every(n => String(m['group' + n] || '').trim().toLowerCase() === rule[n])); };
  const mine = byWh ? Object.keys(wh).map(tk) : [];
  // Kim, 21 Dec 2026 (option A, widened): a product with no L1 or no L3 in the master (or not in it) is not limited by the group rule.
  const ungrouped = mat => { const m = pm[String(mat || '').trim().toUpperCase()]; return !m || !String(m.group1 || '').trim() || !String(m.group3 || '').trim(); };   // Kim, 21 Dec 2026: a product without L1 or without L3 is not hidden
  const prodOk = mat => {
    if (!anyP || ungrouped(mat)) return true;
    const m = pm[String(mat || '').trim().toUpperCase()] || {}, g1 = String(m.group1 || '').trim(), g2 = String(m.group2 || '').trim().toLowerCase(), g3 = String(m.group3 || '').trim().toLowerCase();
    return !!((g2 && l2[g2]) || (g3 && l3[g3]) || (g2 && cats[(g1 ? g1.toLowerCase() + ' > ' : '') + g2]) || (g2 && cats[g2]) || cats[String(m.group || '').trim().toLowerCase()]);
  };
  const whOf = (bin, sloc) => map.bin[String(bin || '').trim().toUpperCase()] || map.sloc[String(sloc || '').trim()] || '';
  const binOk = bin => !anyW || !!wh[String(map.bin[String(bin || '').trim().toUpperCase()] || '').toLowerCase()];
  const f = (mat, bin, sloc) => {
    if (!prodOk(mat)) return false;
    if (!anyW) return true;
    if (bin === undefined && sloc === undefined) return !byWh || mine.some(t => keep(t, mat));
    const g = whOf(bin, sloc).toLowerCase();
    if (!wh[g]) return false;
    return !byWh || keep(tk(g), mat);
  };
  f.bin = binOk;
  return f;
}
/** Bin → WH Group (Bin tab "WH Group") and SLoc → WH Group (master Warehouse tab "Sloc" + "WH Group"), once per run. */
let WH_MAP_ = null;
function whMap_() {
  if (WH_MAP_) return WH_MAP_;
  const out = { bin: {}, sloc: {}, tk: {}, known: {} };   // known: every group name that has a tick column in the Warehouse tab ('1:name' / '2:name' / '3:name')   // tk: WH Group (lower case) → [ { '1'|'2'|'3': group name (lower case) } ] ticked in the Warehouse tab
  const d = binRows_(), cb = binHead_(d.head).code, cg = d.head.indexOf('WH Group');
  if (cb >= 0 && cg >= 0) d.rows.forEach(r => { const b = String(r[cb]).trim().toUpperCase(), g = String(r[cg]).trim(); if (b && g) out.bin[b] = g; });
  const sh = mdTab_('Warehouse');
  if (sh && sh.getLastRow() > 1) {
    const all = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getDisplayValues();
    // header row = the first row (of the top 5) holding "WH Group" or "Sloc"; a row above it may hold a banner of
    // group names (e.g. L2 over the L3 tick columns, merged cells → carried to the right) (Kim, 6 Dec 2026)
    const low = r => r.map(x => String(x).trim().toLowerCase());
    let hr = all.slice(0, 5).findIndex(r => { const l = low(r); return l.indexOf('wh group') >= 0 || l.indexOf('sloc') >= 0; });
    if (hr < 0) hr = 0;
    const h = low(all[hr]), v = all.slice(hr);
    let last = ''; const ban = hr > 0 ? low(all[hr - 1]).map(x => (last = x || last)) : [];
    const cs = h.indexOf('sloc'), cw = h.indexOf('wh group') >= 0 ? h.indexOf('wh group') : h.indexOf('warehouse code');
    if (cs >= 0 && cw >= 0) v.slice(1).forEach(r => { const sl = String(r[cs]).trim(), g = String(r[cw]).trim(); if (sl && g && !out.sloc[sl]) out.sloc[sl] = g; });
    // tick-box columns (TRUE/FALSE): header and banner = Material Group names (L1, L2 or L3, found in the Product tab)
    const P = pm_(), lvl = {}; Object.keys(P).forEach(mt => { const m = P[mt]; ['3', '2', '1'].forEach(n => { const x = String(m['group' + n] || '').trim().toLowerCase(); if (x && !lvl[x]) lvl[x] = n; }); });
    const ruleOf = k => { const r = {}; if (h[k] && !lvl[h[k]]) return r;   // a header no product uses = no rule
      if (ban[k] && lvl[ban[k]]) r[lvl[ban[k]]] = ban[k]; if (h[k] && lvl[h[k]]) r[lvl[h[k]]] = h[k]; return r; };
    const ticks = h.map((x, k) => (k !== cw && k !== cs && Object.keys(ruleOf(k)).length && v.slice(1).some(r => /^(true|false)$/i.test(String(r[k]).trim())) ? k : -1)).filter(k => k >= 0);
    ticks.forEach(k => { const rl = ruleOf(k); Object.keys(rl).forEach(n => { out.known[n + ':' + rl[n]] = 1; }); });
    if (cw >= 0) v.slice(1).forEach(r => { const g = String(r[cw]).trim().toLowerCase(); if (!g) return;
      ticks.forEach(k => { if (!/^true$/i.test(String(r[k]).trim())) return; const t = out.tk[g] = out.tk[g] || [], rule = ruleOf(k), key = JSON.stringify(rule);
        if (!t.some(x => JSON.stringify(x) === key)) t.push(rule); }); });
  }
  return (WH_MAP_ = out);
}

// ---------------------------------------------------------------- data
function settings_() {
  const m = {};
  objs_(SH.SET, SET_COLS).forEach(r => { m[r.Setting] = r.Value; });
  return { tol: Number(m.TOLERANCE_PCS) || 0, listSize: Number(m.DAILY_LIST_SIZE) || 20, win: Number(m.ACCURACY_WINDOW) || 10, addBin: !/^(no|n|false|0|off)$/i.test(String(m.ADD_BIN_ENABLED == null ? 'Yes' : m.ADD_BIN_ENABLED).trim()), hasAddBin: m.ADD_BIN_ENABLED != null,
    backDays: m.COUNT_BACK_DAYS == null || m.COUNT_BACK_DAYS === '' ? 7 : backDays_(m.COUNT_BACK_DAYS) };
}

// Kim, 28 Dec 2026: an edited count may be dated up to this many days back (setting COUNT_BACK_DAYS, set by an admin).
function backDays_(v) { return Math.max(0, Math.min(60, Math.floor(Number(v) || 0))); }
function countBackSave_(user, p) {
  if (!counter_(user).admin) fail_('AUTH', 'Only admins can change this.', 'មានតែអ្នកគ្រប់គ្រងទេ ដែលអាចកែបាន។');
  const days = backDays_(p.days);
  const list = objs_(SH.SET, SET_COLS).filter(r => r.Setting !== 'COUNT_BACK_DAYS');
  list.push({ Setting: 'COUNT_BACK_DAYS', Value: String(days), Note: 'How many days back a count may be dated in the Count report.' });
  writeObjs_(SH.SET, SET_COLS, list);
  return { days: days };
}

// Bin Master is the storage-bin master list: the bin code is the "STORAGE BIN" column (or "Bin"), Warehouse and Active.
const binHead_ = h => ({ code: h.indexOf('STORAGE BIN') >= 0 ? h.indexOf('STORAGE BIN') : h.indexOf('Bin'), wh: h.indexOf('Warehouse'), active: h.indexOf('Active'),
  last: h.indexOf('Last Count'), status: h.indexOf('Last Status'), grp: h.indexOf('WH Group') });
function binRows_() {
  const sh = sheet_(SH.BIN, BIN_COLS);
  if (sh.getLastRow() < 2) return { sh: sh, head: [], rows: [] };
  const v = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getDisplayValues();
  return { sh: sh, head: v[0].map(h => String(h).trim()), rows: v.slice(1) };
}
// Diagnostic (Kim, 21 Dec 2026): which Bin file the app reads and how many rows it holds, shown under the Bins number.
function binSrc_() {
  try {
    const sh = sheet_(SH.BIN, BIN_COLS), ss = sh.getParent();
    return { file: ss.getName(), id: ss.getId(), tab: sh.getName(), rows: Math.max(0, sh.getLastRow() - 1), wh: Object.keys(whMap_().bin).length };
  } catch (e) { return { error: String(e) }; }
}
function bins_() {
  const d = binRows_(), c = binHead_(d.head);
  if (c.code < 0) return [];
  return d.rows.filter(r => String(r[c.code]).trim() && (c.active < 0 || yes_(r[c.active]))).map(r => ({
    bin: String(r[c.code]).trim(), warehouse: c.wh >= 0 ? String(r[c.wh]).trim() : '',
    lastCount: c.last >= 0 ? String(r[c.last]).trim() : '', lastStatus: c.status >= 0 ? String(r[c.status]).trim() : '', active: true,
    group: c.grp >= 0 ? String(r[c.grp]).trim() : '' }));
}

// Stock lines of one bin (or all, when bin is empty). Each line is one material + batch + SLOC.
function stock_(bin) {
  const pm = pm_();
  return objs_(SH.STK, STK_COLS).filter(r => r.Bin && (!bin || r.Bin.toUpperCase() === bin.toUpperCase())).map(r => {
    const m = pm[String(r.Material).toUpperCase()] || {};
    // Product Master (the one master, Kim 13 Dec 2026) wins; the value typed in Stock On Hand is only used when the master has none.
    const typed = num_(r['Pcs per Bundle']);
    return { bin: r.Bin, material: r.Material, desc: r.Description, batch: r.Batch, sloc: r.SLOC, uom: r.UoM || 'PC',
      pcsPerBundle: m.ppb > 0 ? m.ppb : typed || 1, kgPerPc: m.kg || 0, book: num_(r['Book Qty']),
      group: m.group || '', countDate: [r['Count Date'] || '', r['Count Time'] || ''].join(' ').trim(),
      // Counted Qty column (new) or, for counts before it, book + Difference; blank when never counted.
      counted: r['Counted Qty'] !== undefined && r['Counted Qty'] !== '' ? num_(r['Counted Qty']) : (r.Difference !== undefined && r.Difference !== '' && r['Count Date'] ? num_(r['Book Qty']) + num_(r.Difference) : ''),
      diff: r.Difference !== undefined && r.Difference !== '' ? num_(r.Difference) : '', countedBy: r['Counted By'] || '' };
  });
}
// Product Master list, kept 10 minutes. An empty tab is filled from PM_SEED (ProductMaster.gs) first.
// Columns are found by name, so Kim's own headers work: "PC/Bundle" or "Pcs per Bundle", "Kg/PC" or "Kg per Pc",
// and an optional "UoM" / "SAP UoM" / "Base UoM" (the unit SAP books the material in).
let PML_ = null;
function pmList_() {
  if (PML_) return PML_;   // Kim, 21 Dec 2026: once per run (the first screen asked 4 times, ~4 s each)
  const cache = CacheService.getScriptCache();
  const hit = cacheGetBig_('pml');   // the list is over 100 KB: stored in pieces, otherwise it was re-read from the sheet every time
  if (hit) { try { return (PML_ = JSON.parse(hit)); } catch (e) { /* read again */ } }
  const sh = sheet_(SH.PM, PM_COLS);
  if (sh.getLastRow() < 2 && typeof PM_SEED !== 'undefined' && PM_SEED.length) {
    sh.getRange(1, 1, 1, PM_COLS.length).setValues([PM_COLS]);
    sh.getRange(2, 1, PM_SEED.length, PM_COLS.length).setNumberFormat('@').setValues(PM_SEED.map(r => r.map(String)));
  }
  const norm = h => String(h).toLowerCase().replace(/[^a-z0-9]/g, '');
  const get = (r, names) => { for (const k in r) if (names.indexOf(norm(k)) >= 0 && r[k] !== '') return r[k]; return ''; };
  const out = objs_(SH.PM, PM_COLS).filter(r => get(r, ['material', 'materialcode', 'sku'])).map(r => ({
    material: get(r, ['material', 'materialcode', 'sku']), desc: get(r, ['description', 'materialdescription']),
    group: get(r, ['materialgroupl4', 'group']), group2: get(r, ['materialgroupl2']), group3: get(r, ['materialgroupl3']), group1: get(r, ['materialgroupl1']), mtype: get(r, ['materialtype']), mdetail: get(r, ['materialdetail']), size: get(r, ['size', 'pipesize']),
    ppb: num_(get(r, ['pcbundle', 'pcsbundle', 'pcsperbundle', 'pcperbundle'])), kg: num_(get(r, ['kgpc', 'kgperpc', 'kgpcs', 'kgperpcs'])),
    uom: String(get(r, ['uom', 'sapuom', 'baseuom', 'unit'])).toUpperCase() }));
  cachePutBig_('pml', JSON.stringify(out), 1800); PML_ = out;
  return out;
}
// Nightly OneDrive copy (Kim, 28 Nov 2026): the Google Sheet "Master Data - All - For Apps" stays the one place to edit;
// a task on Kim's PC (tools/product-master-sync/backup-master-data.ps1) fetches it as .xlsx with the same PM_SYNC_KEY
// and saves a read-only copy in OneDrive ...\Master Data (All).
function mdBackup_(body) {
  const key = prop_('PM_SYNC_KEY');
  if (!key || String(body.key || '') !== key) fail_('AUTH', 'Wrong sync key.');
  const id = PropertiesService.getScriptProperties().getProperty('MASTER_SHEET_ID') || MD_SHEET_DEFAULT;
  const res = UrlFetchApp.fetch('https://docs.google.com/spreadsheets/d/' + id + '/export?format=xlsx',
    { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) fail_('BAD', 'Export failed (' + res.getResponseCode() + ').');
  const bytes = res.getBlob().getBytes();
  return { name: 'Master Data - All - For Apps (app copy).xlsx', size: bytes.length, at: new Date().toISOString(), b64: Utilities.base64Encode(bytes) };
}

// Product Master from Kim's Excel (Kim, 20 Nov 2026): OneDrive ...\Product Master (in use), sheet "Product Master".
// A task on Kim's PC (tools/product-master-sync) posts the rows here with the PM_SYNC_KEY script property.
// The tab is replaced by the Excel rows. Kg/PC and UoM are not in the Excel yet, so the values already typed in the
// tab are kept for the same material (an Excel column named Kg/PC or UoM wins when it is there).
function pmSync_(body) {
  const key = prop_('PM_SYNC_KEY');
  if (!key || String(body.key || '') !== key) fail_('AUTH', 'Wrong sync key.');
  const rows = Array.isArray(body.rows) ? body.rows : [];
  if (rows.length < 10) fail_('BAD', 'Too few Product Master rows (' + rows.length + '); nothing changed.');
  const norm = h => String(h).toLowerCase().replace(/[^a-z0-9]/g, '');
  const pick = (r, names) => { for (const k in r) if (names.indexOf(norm(k)) >= 0 && r[k] !== '' && r[k] != null) return String(r[k]).trim(); return ''; };
  const old = {};
  objs_(SH.PM, PM_COLS).forEach(r => {
    const m = pick(r, ['material', 'materialcode', 'sku']).toUpperCase();
    if (m) old[m] = { kg: pick(r, ['kgpc', 'kgperpc', 'kgpcs', 'kgperpcs']), uom: pick(r, ['uom', 'sapuom', 'baseuom', 'unit']) };
  });
  // Main columns first (names the app reads), then every other Excel column in Excel order (Kim, 20 Nov: Product menu shows them all).
  const MAIN = [['Material', ['materialcode', 'material', 'sku']], ['Description', ['materialdescription', 'description']],
    ['Material Group L1', ['materialgroupl1']], ['Material Group L2', ['materialgroupl2']], ['Material Group L3', ['materialgroupl3']],
    ['Material Group L4', ['materialgroupl4', 'group']], ['ABC Class', ['class', 'abcclass']], ['Size', ['size', 'pipesize']], ['Grade', ['grade']],
    ['Brand', ['brand']], ['UoM', ['uom', 'baseuom', 'uomsap', 'sapuom']], ['PC/Bundle', ['pcsbundle', 'pcbundle', 'pcsperbundle']], ['Kg/PC', ['kgpc', 'kgperpc', 'weightpc']]];
  const used = {};
  MAIN.forEach(c => c[1].forEach(n => { used[n] = 1; }));
  const xhead = (Array.isArray(body.head) && body.head.length ? body.head : Object.keys(rows[0] || {})).map(h => String(h || '').trim())
    .filter((h, i, a) => h && !used[norm(h)] && norm(h) !== 'source' && a.indexOf(h) === i);
  const head = MAIN.map(c => c[0]).concat(xhead, ['Source']);
  const seen = {};
  const out = [];
  rows.forEach(r => {
    const m = pick(r, MAIN[0][1]);
    if (!m || seen[m.toUpperCase()]) return;
    seen[m.toUpperCase()] = 1;
    const o = old[m.toUpperCase()] || {};
    const main = MAIN.map(c => pick(r, c[1]));
    main[10] = (main[10] || o.uom || '').toUpperCase();
    main[12] = main[12] || o.kg || '';
    out.push(main.concat(xhead.map(h => (r[h] == null ? '' : String(r[h]).trim())), ['Excel ' + String(body.file || '').slice(0, 80)]));
  });
  const sh = sheet_(SH.PM, PM_COLS);
  const lastRow = sh.getLastRow(), lastCol = Math.max(sh.getLastColumn(), head.length);
  if (lastRow > 0) sh.getRange(1, 1, lastRow, lastCol).clearContent();
  sh.getRange(1, 1, out.length + 1, head.length).setNumberFormat('@').setValues([head].concat(out));
  try { PML_ = null; PMM_ = null; cacheDelBig_('pml'); } catch (e) { /* cache gone already */ }
  const now = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm');
  return { rows: out.length, at: now };
}
// Product menu (Kim, 20 Nov 2026): the whole Product Master tab, for admins and supervisors (Users Role contains "Supervisor").
function productTable_(user) {
  const who = counter_(user);
  if (!who.admin && !/supervisor/i.test(String(who.role || ''))) fail_('NOACCESS', 'Only admins and supervisors can see the Product list.', 'មានតែអ្នកគ្រប់គ្រង និងប្រធានក្រុមទេ ដែលអាចមើលបញ្ជីផលិតផល។');
  const sh = sheet_(SH.PM, PM_COLS);
  if (sh.getLastRow() < 1) return { head: [], rows: [] };
  const v = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getDisplayValues();
  const head = v[0].map(h => String(h).trim());
  const keep = head.map((h, i) => i).filter(i => head[i]);
  return { head: keep.map(i => head[i]), rows: v.slice(1).filter(r => r.some(x => x !== '')).map(r => keep.map(i => r[i])) };
}
// ---------------------------------------------------------------- SAP variance log (Kim, 27 Nov 2026)
// SAP check "Save variance": one row per variance case (material + batch [+ bin, SLOC]) in Variance Log, kept open until it is
// resolved by hand or the next saved SAP file matches. Variance Snapshots = one row per saved SAP file (match rate history).
const VAR_COLS = ['Case ID', 'First Seen', 'Last Seen', 'Times', 'Key', 'Bin', 'Material', 'Batch', 'SLOC', 'Description', 'UoM',
  'Digital', 'SAP', 'Variance', 'Result', 'Reason', 'Remark', 'Owner', 'Status', 'Action', 'Resolved At', 'Updated By', 'Last Snapshot',
  'Due Date', 'Assignee Email', 'Assigned By', 'Assigner Email', 'Assigned At', 'Task Note'];
const VSN_COLS = ['Snapshot ID', 'Saved At', 'File', 'Snapshot', 'Compared By', 'Lines', 'Match', 'Variances', 'Saved By'];
const VAR_STATUS = ['Open', 'Investigating', 'Resolved'];
const isResolved_ = s => /^resolved/i.test(String(s || ''));
// Writes objects back to a tab by header name (columns Kim adds or moves stay where they are).
function writeObjs_(name, cols, list) {
  const sh = sheet_(name, cols);
  let head = sh.getLastColumn() ? sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(h => String(h).trim()) : [];
  const miss = cols.filter(c => head.indexOf(c) < 0);
  if (miss.length) { sh.getRange(1, head.length + 1, 1, miss.length).setValues([miss]).setFontWeight('bold'); head = head.concat(miss); }
  const last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, head.length).clearContent();
  if (list.length) sh.getRange(2, 1, list.length, head.length).setNumberFormat('@').setValues(list.map(o => head.map(h => (o[h] == null ? '' : String(o[h])))));
}
// Confirm match (Kim, 16 Dec 2026, mockup https://claude.ai/artifact/XXogHUojbkCcrKYg2iGpxW): ticked Match lines on the SAP check are written
// to the Variance Log as Resolved, Action "Confirmed match", Last Seen = the compare date, with the counted and SAP qty in the Remark.
function matchConfirm_(user, p) {
  const who = counter_(user), by = name_(who, user), level = clip_(p.level, 60), day = clip_(p.day, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) fail_('BAD', 'No compare date.');
  const rows = Array.isArray(p.rows) ? p.rows.slice(0, 3000) : [];
  const cases = objs_(SH.VAR, VAR_COLS), now = new Date(), stamp = fmt_(now, 'yyyy-MM-dd HH:mm');
  const have = {}; cases.forEach(c => { if (c.Action === 'Confirmed match') have[c.Key + '|' + String(c['Last Seen']).slice(0, 10)] = 1; });
  let seq = cases.filter(c => String(c['Case ID']).indexOf('VC-' + fmt_(now, 'yyMMdd')) === 0).length;
  const q = v => Number(Math.round((Number(v) || 0) * 1000) / 1000).toLocaleString('en-US');
  const dd = day.slice(8, 10) + '/' + day.slice(5, 7), out = [];
  rows.forEach(r => {
    const key = level + ':' + String(r.key || '').toUpperCase();
    if (!r.key || have[key + '|' + day]) return;
    const u = clip_(r.uom, 10), cnt = r.counted == null || r.counted === '' ? null : num_(r.counted), unc = num_(r.unc);
    const tot = cnt == null ? num_(r.digital) : cnt + unc;
    const rmk = 'Confirmed ' + dd + ': Counted ' + q(tot) + ' ' + u + (cnt != null && unc ? ' (' + q(cnt) + ' counted + ' + q(unc) + ' app)' : '') + ' = SAP ' + q(r.sap) + ' ' + u + ' · ' + by + ' ' + fmt_(now, 'dd/MM HH:mm');
    seq++;
    const c = { 'Case ID': 'VC-' + fmt_(now, 'yyMMdd') + '-' + ('00' + seq).slice(-3), 'First Seen': day, 'Last Seen': day, Times: '1', Key: key, Bin: clip_(r.bin, 40), Material: clip_(r.material, 40),
      Batch: clip_(r.batch, 40), SLOC: clip_(r.sloc, 20), Description: clip_(r.desc, 120), UoM: u, Digital: String(num_(r.digital)), SAP: String(num_(r.sap)), Variance: '0', Result: 'match',
      Reason: '', Remark: rmk, Owner: '', Status: 'Resolved', Action: 'Confirmed match', 'Resolved At': stamp, 'Updated By': by, 'Last Snapshot': 'CM-' + day };
    cases.push(c); have[key + '|' + day] = 1; out.push(c);
  });
  if (out.length) writeObjs_(SH.VAR, VAR_COLS, cases);
  return { cases: out };
}
function matchUndo_(user, p) {
  const who = counter_(user);
  if (!who.admin) fail_('DENIED', 'Only an admin can undo a confirmed match.', 'មានតែ Admin ទេដែលអាចដកការបញ្ជាក់បាន។');
  const cases = objs_(SH.VAR, VAR_COLS), id = String(p.id || '');
  const left = cases.filter(c => !(c['Case ID'] === id && c.Action === 'Confirmed match'));
  if (left.length !== cases.length) writeObjs_(SH.VAR, VAR_COLS, left);
  return { removed: cases.length - left.length };
}
function varSave_(user, p) {
  const who = counter_(user);
  return varSaveCore_(name_(who, user), p);
}
function varSaveCore_(by, p) {
  const file = clip_(p.file, 120), snap = clip_(p.at, 40), level = clip_(p.level, 60);
  if (!file || !snap) fail_('BAD', 'Load a SAP file first.', 'សូមនាំចូលឯកសារ SAP ជាមុនសិន។');
  const rows = Array.isArray(p.rows) ? p.rows.slice(0, 5000) : [];
  const matched = {}; (Array.isArray(p.matched) ? p.matched : []).forEach(k => { matched[level + ':' + String(k).toUpperCase()] = 1; });
  let h = 0; String(file + '|' + snap).split('').forEach(ch => { h = (h * 31 + ch.charCodeAt(0)) >>> 0; });
  const sid = 'VS-' + h.toString(36).toUpperCase();
  const now = fmt_(new Date(), 'yyyy-MM-dd HH:mm');
  const snaps = objs_(SH.VSN, VSN_COLS);
  const s0 = snaps.find(s => s['Snapshot ID'] === sid);
  const srow = { 'Snapshot ID': sid, 'Saved At': now, File: file, Snapshot: snap, 'Compared By': level, Lines: String(num_(p.lines)), Match: String(num_(p.match)), Variances: String(rows.length), 'Saved By': by };
  if (s0) Object.assign(s0, srow); else snaps.push(srow);
  const cases = objs_(SH.VAR, VAR_COLS);
  const open = {}; cases.forEach(c => { if (!isResolved_(c.Status)) open[c.Key] = c; });
  let seq = cases.filter(c => String(c['Case ID']).indexOf('VC-' + fmt_(new Date(), 'yyMMdd')) === 0).length;
  let added = 0, updated = 0, closed = 0;
  rows.forEach(r => {
    const key = level + ':' + String(r.key || '').toUpperCase();
    const vals = { Bin: clip_(r.bin, 40), Material: clip_(r.material, 40), Batch: clip_(r.batch, 40), SLOC: clip_(r.sloc, 20), Description: clip_(r.desc, 120), UoM: clip_(r.uom, 10),
      Digital: r.digital == null ? '' : String(num_(r.digital)), SAP: r.sap == null ? '' : String(num_(r.sap)), Variance: String(num_(r.variance)), Result: clip_(r.status, 20), 'Last Seen': snap };
    if (r.reason != null && String(r.reason).trim()) vals.Reason = clip_(r.reason, 60);
    if (r.remark != null && String(r.remark).trim()) vals.Remark = clip_(r.remark, 300);
    let c = open[key];
    if (c) {
      if (c['Last Snapshot'] !== sid) c.Times = String((num_(c.Times) || 1) + 1);
      Object.assign(c, vals, { 'Last Snapshot': sid, 'Updated By': by }); updated++;
    } else {
      seq++;
      c = Object.assign({ 'Case ID': 'VC-' + fmt_(new Date(), 'yyMMdd') + '-' + ('00' + seq).slice(-3), 'First Seen': snap, Times: '1', Key: key, Reason: '', Remark: '', Owner: '',
        Status: 'Open', Action: '', 'Resolved At': '' }, vals, { 'Last Snapshot': sid, 'Updated By': by });
      cases.push(c); open[key] = c; added++;
    }
  });
  // An open case that matches in this SAP file is closed by itself.
  const shut = {};
  cases.forEach(c => { if (!isResolved_(c.Status) && matched[c.Key]) { c.Status = 'Resolved'; c.Action = c.Action || 'Matched in SAP'; c['Resolved At'] = now; c['Updated By'] = by; closed++;
    if (c['Assignee Email']) (shut[c['Assignee Email']] = shut[c['Assignee Email']] || []).push(c); } });
  writeObjs_(SH.VSN, VSN_COLS, snaps);
  writeObjs_(SH.VAR, VAR_COLS, cases);
  Object.keys(shut).forEach(k => { try { invNotify_(shut[k], 'closed', {}); } catch (e) { console.log('closed note: ' + e.message); } });
  return { snapshot: sid, added: added, updated: updated, closed: closed };
}
// Variance comments on the Stock list (Kim, 14 Dec 2026): one row per stock date + material + UoM, written by a Supervisor,
// Reviewer or admin (reason + note). The numbers seen at that moment are kept too. A blank reason removes the row.
const CMT_COLS = ['Date', 'Material', 'UoM', 'Description', 'Reason', 'Note', 'App', 'Counted', 'SAP', 'By', 'At'];
const cmtOk_ = who => !!who && (!!who.admin || /supervis|review/i.test(String(who.role || '')));
function stkCmtList_(user, p) {
  counter_(user);
  const d = clip_(p.date, 10);
  const rows = objs_(SH.CMT, CMT_COLS).filter(r => r.Date === d);
  return { rows: p.lite ? rows.map(r => ({ Material: r.Material, UoM: r.UoM, Reason: r.Reason, Note: r.Note, App: r.App, Counted: r.Counted, At: r.At })) : rows };
}
function stkCmtSave_(user, p) {
  const who = counter_(user);
  if (!cmtOk_(who)) fail_('NOACCESS', 'Only supervisors, reviewers and admins can add comments.', 'មានតែប្រធានក្រុម អ្នកត្រួតពិនិត្យ និងអ្នកគ្រប់គ្រងទេ ដែលអាចបញ្ចូលមតិ។');
  // p.rows = many lines with the same reason and note (Count report remarks, Kim, 27 Dec 2026).
  const d = clip_(p.date, 10), many = Array.isArray(p.rows), items = (many ? p.rows.slice(0, 20000) : [p])
    .map(x => ({ x: x, mat: clip_(x.material, 40), uom: clip_(x.uom, 10) }));
  if (!/^\d{4}-\d\d-\d\d$/.test(d) || !items.length || items.some(i => !i.mat)) fail_('BAD', 'Date and material are needed.', 'ត្រូវការថ្ងៃ និងសម្ភារៈ។');
  const key = (mat, uom) => String(mat).toUpperCase() + '\n' + String(uom).toUpperCase(), mine = new Set(items.map(i => key(i.mat, i.uom)));
  const all = objs_(SH.CMT, CMT_COLS), hit = [], reason = clip_(p.reason, 60);
  all.forEach((r, i) => { if (r.Date === d && mine.has(key(r.Material, r.UoM))) hit.push(i); });
  const nv = v => (v == null || v === '' ? '' : String(num_(v))), by = name_(who, user), at = fmt_(new Date(), 'yyyy-MM-dd HH:mm');
  // Kim, 28 Dec 2026: a confirmed line is changed by an admin only, while the qty that was confirmed is still the same.
  if (!who.admin) {
    const held = {}; hit.forEach(i => { const r = all[i]; if (/^Confirmed (match|over|short)$/.test(r.Reason)) held[key(r.Material, r.UoM)] = r; });
    const same = (a, b) => b == null || b === '' || nv(a) === nv(b);
    if (items.some(i => { const r = held[key(i.mat, i.uom)]; return r && same(r.Counted, i.x.counted) && same(r.App, i.x.app); })) fail_('DENIED', 'A confirmed line can only be changed by an admin.', 'ជួរដែលបានបញ្ជាក់ហើយ មានតែអ្នកគ្រប់គ្រងទេដែលអាចកែ។');
  }
  const added = reason ? items.map(i => ({ Date: d, Material: i.mat, UoM: i.uom, Description: clip_(i.x.desc, 120), Reason: reason, Note: clip_(i.x.note != null ? i.x.note : p.note, 300),
    App: nv(i.x.app), Counted: nv(i.x.counted), SAP: nv(i.x.sap), By: by, At: at })) : [];
  stkCmtWrite_(all, hit, added, key);
  return many ? { row: added[0] || null, rows: added.length, perRow: true } : { row: added[0] || null };
}
// Kim, 28 Dec 2026: "my confirmed items always reset including remark": only 20,000 rows were kept, so a big confirm
// pushed out the older ones. A few lines are now written on their own rows; a big save rewrites the tab.
const CMT_MAX = 100000;
function stkCmtWrite_(all, hit, added, key) {
  const next = {}; added.forEach(o => { next[key(o.Material, o.UoM)] = o; });
  // In place: every old row has its new one, and there are few of them.
  if (added.length && added.length <= 50 && hit.every(i => next[key(all[i].Material, all[i].UoM)]) && new Set(hit.map(i => key(all[i].Material, all[i].UoM))).size === hit.length && all.length + added.length <= CMT_MAX) {
    const sh = sheet_(SH.CMT, CMT_COLS), head = sh.getLastColumn() ? sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(h => String(h).trim()) : [];
    if (CMT_COLS.every(c => head.indexOf(c) >= 0)) {
      const row = o => head.map(h => (o[h] == null ? '' : String(o[h]))), put = (at, list) => sh.getRange(at, 1, list.length, head.length).setNumberFormat('@').setValues(list);
      hit.forEach(i => { const k = key(all[i].Material, all[i].UoM); put(i + 2, [row(next[k])]); delete next[k]; });
      const fresh = Object.keys(next).map(k => row(next[k]));
      if (fresh.length) put(all.length + 2, fresh);
      return;
    }
  }
  const gone = new Set(hit);
  writeObjs_(SH.CMT, CMT_COLS, all.filter((r, i) => !gone.has(i)).concat(added).slice(-CMT_MAX));
}
function varList_(user) {
  const see = seeFn_(counter_(user));
  // Kim, 16 Dec 2026: every OPEN case (the log passed 4,700 rows and the old "last 3000" cut dropped saved reasons), + last 1000 resolved.
  const all = objs_(SH.VAR, VAR_COLS).filter(r => !see || see(r.Material, r.Bin, r.SLOC));
  const done = all.filter(r => isResolved_(r.Status)).slice(-1000), keepD = {}; done.forEach(r => { keepD[r['Case ID']] = 1; });
  return { cases: all.filter(r => !isResolved_(r.Status) || keepD[r['Case ID']]), snaps: objs_(SH.VSN, VSN_COLS).slice(-60), reasons: varReasons_(), varQ: varQ_() };
}
// Kim, 29 Dec 2026: "Last Q Variance" in the Count report. Tab "Last Q Variance": Q, Material, Batch, Bin, UoM,
// Difference, Reason. Only the newest quarter in the tab is sent.
function lastQ_(user) {
  const see = seeFn_(counter_(user)), sh = ss_().getSheetByName('Last Q Variance');
  if (!sh || sh.getLastRow() < 2) return { q: '', rows: [] };
  const v = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues(), head = v[0].map(h => String(h).trim().toLowerCase());
  const [cQ, cM, cB, cBin, cU, cD, cR] = ['q', 'material', 'batch', 'bin', 'uom', 'difference', 'reason'].map(h => head.indexOf(h));
  if (cM < 0 || cD < 0) return { q: '', rows: [] };
  const txt = (r, i) => (i < 0 || r[i] == null ? '' : String(r[i]).trim());
  const qn = x => { const a = x.match(/Q\s*(\d)\D*(\d{4})/i); return a ? Number(a[2]) * 10 + Number(a[1]) : 0; };
  const top = Math.max.apply(null, [0].concat(v.slice(1).map(r => qn(txt(r, cQ)))));
  const rows = [];
  let q = '';
  v.slice(1).forEach(r => {
    const mat = txt(r, cM), d = Number(txt(r, cD).replace(/,/g, ''));
    if (!mat || txt(r, cD) === '' || !isFinite(d) || (top && txt(r, cQ) && qn(txt(r, cQ)) !== top)) return;
    if (see && !see(mat, txt(r, cBin), '')) return;
    q = q || txt(r, cQ);
    rows.push([mat, txt(r, cB), txt(r, cBin), txt(r, cU), d, txt(r, cR)]);
  });
  return { q: q, rows: rows };
}
// Quarterly physical count (Kim, 16 Dec 2026): tab "Variance Q", Material + Difference (col M) + Q. Summed per material; newest Q label.
function varQ_() {
  const sh = ss_().getSheetByName('Variance Q');
  if (!sh || sh.getLastRow() < 2) return { q: '', m: {} };
  const v = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues(), head = v[0].map(h => String(h).replace(/[\s\u200b]+/g, ' ').trim().toLowerCase());
  const cM = head.indexOf('material'), cD = head.indexOf('difference') >= 0 ? head.indexOf('difference') : 12, cQ = head.indexOf('q');
  // Only the newest quarter (Q3-2026 < Q4-2026 < Q1-2027); rows without a Q count with it.
  const qn = x => { const a = String(x || '').match(/Q\s*(\d)\D*(\d{4})/i); return a ? Number(a[2]) * 10 + Number(a[1]) : 0; };
  const top = cQ < 0 ? 0 : Math.max.apply(null, [0].concat(v.slice(1).map(r => qn(r[cQ]))));
  const m = {}, qs = {};
  v.slice(1).forEach(r => { if (top && cQ >= 0 && String(r[cQ] || '').trim() && qn(r[cQ]) !== top) return; const mat = String(r[cM] == null ? '' : r[cM]).trim().toUpperCase().replace(/^0+/, ''); if (!mat) return;
    const d = Number(String(r[cD]).replace(/,/g, '')); if (!isFinite(d) || String(r[cD]).trim() === '' || String(r[cD]).trim() === '-') return;
    m[mat] = Math.round(((m[mat] || 0) + d) * 1000) / 1000; if (cQ >= 0 && r[cQ]) qs[String(r[cQ]).trim()] = 1; });
  return { q: Object.keys(qs).sort().join(', '), m: m };
}
// Variance reasons (Kim, 16 Dec 2026): master file tab "Variance Reasons" = Reason (English) | Reason (Khmer) | Active. Blank = app's own list.
// Cache values are limited to 100 KB, so a big text is cut in 90 KB pieces (Kim, 21 Dec 2026: the batch list was parsed from every MB52 / EWM
// file on each call because the EWM list is larger than one value; this is what made batch scanning slow or empty).
function cachePutBig_(key, str, ttl) {
  try {
    const c = CacheService.getScriptCache(), n = Math.ceil(str.length / 90000), o = {};
    for (let i = 0; i < n; i++) o[key + '#' + i] = str.slice(i * 90000, (i + 1) * 90000);
    o[key + '#n'] = String(n);
    c.putAll(o, ttl);
  } catch (e) { /* too big for the cache: next call parses again */ }
}
function cacheGetBig_(key) {
  try {
    const c = CacheService.getScriptCache(), n = Number(c.get(key + '#n'));
    if (!n) return null;
    const keys = []; for (let i = 0; i < n; i++) keys.push(key + '#' + i);
    const got = c.getAll(keys); let out = '';
    for (let i = 0; i < n; i++) { const v = got[key + '#' + i]; if (v == null) return null; out += v; }
    return out;
  } catch (e) { return null; }
}
function cacheDelBig_(key) {
  try { const c = CacheService.getScriptCache(), n = Number(c.get(key + '#n')) || 0, keys = [key + '#n']; for (let i = 0; i < n; i++) keys.push(key + '#' + i); c.removeAll(keys); } catch (e) { /* ignore */ }
}
// Batch -> material (Kim, 17 Dec 2026: "the batch list is in the MB52"): Material + Batch of the newest stored MB52 and EWM files.
// The phone asks once when Stock IN opens; scanning a batch then fills the material.
function batches_(user) {
  const see = seeFn_(counter_(user)), out = {}, files = [], qty = {}, qtyE = {}, qtyBin = {}, descs = {}; let qtyFile = '', qtyBinDone = false;
  // The 8 newest stored MB52 / EWM files, newest first; a file without a Batch column (MB5B) simply adds nothing.
  const all = PropertiesService.getScriptProperties().getProperties();
  const metas = Object.keys(all).filter(x => /^SAP_F_(mb52|ewm)_\d{4}-\d{2}-\d{2}$/.test(x)).sort((a, b) => b.slice(-10).localeCompare(a.slice(-10))).map(x => Object.assign(JSON.parse(all[x]), { key: x, date: x.slice(-10) }))
    .filter((m, i, a) => a.findIndex(y => y.key.slice(0, 10) === m.key.slice(0, 10)) === i);   // Kim, 21 Dec 2026: batch load always uses the LATEST MB52 and the LATEST EWM only (one file of each kind)
  metas.forEach(meta => {
    const k = meta.file || meta.id;
    const ck = 'BAT8|' + meta.id, hit = cacheGetBig_(ck);
    let list = hit ? JSON.parse(hit) : null;
    if (!list) {
      list = [];
      try {
        const rows = Utilities.parseCsv(Utilities.ungzip(DriveApp.getFileById(meta.id).getBlob().setContentType('application/x-gzip')).getDataAsString('UTF-8').replace(/^\uFEFF/, ''));
        // Header may read "Material", "Material Number", "Material No." or "Product" (Kim's MB52, 19 Dec 2026): match all, never "Material Description/Group".
        const matHdr = c => /^(material|product)( ?(number|no\.?|code|num))?$/i.test(String(c).trim());
        const hr = rows.findIndex((r, i) => i < 15 && r.some(matHdr));
        if (hr >= 0) {
          const H = rows[hr].map(h => String(h).trim()), cM = H.findIndex(matHdr), cB = H.findIndex(h => /^batch/i.test(h)), cQ = H.findIndex(h => /^unrestricted/i.test(h)); const cE = cQ < 0 && /^SAP_F_ewm_/.test(meta.key || '') ? H.findIndex(h => /^total$/i.test(h)) : -1, cBin = H.findIndex(h => /^(storage bin|bin)$/i.test(h)), cD = H.findIndex(h => /^(material description|product short description|product description|description)$/i.test(h));   // EWM stock by bin: "Total" (Kim, 21 Dec 2026: fallback qty when MB52 does not list a new batch yet)
          // [batch, material, unrestricted qty summed over the kept SLocs of this file] (Kim, 17 Dec 2026: qty auto-fill from MB52)
          if (cB >= 0) { const sum = {}; rows.slice(hr + 1).forEach(r => { const bt = String(r[cB] || '').trim(), m = String(r[cM] || '').trim(); if (!bt || !m) return; const k = bt + '|' + m, q = cQ >= 0 ? Number(String(r[cQ] || '').replace(/,/g, '')) : cE >= 0 ? Number(String(r[cE] || '').replace(/,/g, '')) : NaN; if (!sum[k]) { sum[k] = [bt, m, null, cD >= 0 ? String(r[cD] || '').trim() : '', {}]; list.push(sum[k]); } if (isFinite(q)) { sum[k][2] = Math.round(((sum[k][2] || 0) + q) * 1000) / 1000; if (cE >= 0 && cBin >= 0) { const bn = String(r[cBin] || '').trim(); if (bn) sum[k][4][bn] = Math.round(((sum[k][4][bn] || 0) + q) * 1000) / 1000; } } }); }
          { const cS2 = H.findIndex(h => /^(storage location|sloc|s\.?loc)$/i.test(h)), best = {}; if (cS2 >= 0 && cB >= 0 && cQ >= 0) { rows.slice(hr + 1).forEach(r => { const bt = String(r[cB] || '').trim(), m = String(r[cM] || '').trim().replace(/^0+(?=\d)/, ''), sl = String(r[cS2] || '').trim(), q = Number(String(r[cQ] || '').replace(/,/g, '')); if (!bt || !m || !sl || !(q > 0)) return; const kk = bt + '|' + m; if (!best[kk] || q > best[kk][1]) best[kk] = [sl, q]; }); list.forEach(x => { const b = best[x[0] + '|' + String(x[1]).replace(/^0+(?=\d)/, '')]; if (b) x[5] = b[0]; }); } }   // Kim, 24 Dec 2026: the SLoc holding most of this batch in the file (sent with the batch, so Stock IN fills it)
        }
      } catch (e) { console.warn('batches ' + k + ': ' + e.message); }
      cachePutBig_(ck, JSON.stringify(list), 21600);
    }
    if (list.length) files.push(meta.file || meta.id);
    list.forEach(x => { const k = (x[0] + '|' + x[1]).toUpperCase(); if (!out[k]) out[k] = [x[0], x[1]]; if (x[5] && out[k][5] == null) out[k][5] = x[5]; const dk = String(x[1]).replace(/^0+(?=\d)/, '').toUpperCase(); if (x[3] && !descs[dk]) descs[dk] = x[3]; });   // description from MB52 / EWM for materials the master lacks (Kim, 21 Dec 2026)
    if (/^SAP_F_ewm_/.test(meta.key || '')) list.forEach(x => { const k = (x[0] + '|' + String(x[1]).replace(/^0+(?=\d)/, '')).toUpperCase(); if (x[2] != null && qtyE[k] == null) { qtyE[k] = x[2]; if (!qtyBinDone) Object.keys(x[4] || {}).forEach(bn => { qtyBin[k + '|' + bn.toUpperCase()] = x[4][bn]; }); } });   // per-bin qty from the newest EWM only
    if (/^SAP_F_ewm_/.test(meta.key || '')) qtyBinDone = true;   // newest EWM first; used only where MB52 has no qty
    if (/^SAP_F_mb52_/.test(meta.key || '')) list.forEach(x => { const k = (x[0] + '|' + String(x[1]).replace(/^0+(?=\d)/, '')).toUpperCase(); if (x[2] != null && qty[k] == null) { qty[k] = x[2]; if (!qtyFile) qtyFile = meta.date || (meta.file || ''); } });   // one batch can be on several materials (e.g. POSCO)
  });
  Object.keys(qtyE).forEach(k => { if (qty[k] == null) qty[k] = qtyE[k]; });
  try {   // + every batch from uploaded MB52 / EWM files, all SLocs
    let js = cacheGetBig_('BATJ');
    if (!js) { js = sapBatchFile_().getBlob().getDataAsString() || '{}'; cachePutBig_('BATJ', js, 21600); }
    const map = JSON.parse(js); Object.keys(map).forEach(k => { if (!out[k]) out[k] = map[k]; });
  } catch (e) { console.warn('batch file: ' + e.message); }
  try {   // real-time MB52 qty (batchLive_) wins while it is from the same day as the newest daily MB52 or later
    if (PropertiesService.getScriptProperties().getProperty('SAP_BATCHQTY_ID')) {
      const c = CacheService.getScriptCache(); let js = c.get('BATQ');
      if (!js) { js = sapBatchQtyFile_().getBlob().getDataAsString() || '{}'; if (js.length < 95000) c.put('BATQ', js, 21600); }
      const live = JSON.parse(js);
      if (live && live.qty && live.at && String(live.at).slice(0, 10) >= String(qtyFile).slice(0, 10)) { Object.keys(qty).forEach(k => { delete qty[k]; }); Object.keys(live.qty).forEach(k => { qty[k] = live.qty[k]; }); qtyFile = live.at; }
    }
  } catch (e) { console.warn('batch qty: ' + e.message); }
  return { rows: Object.keys(out).map(k => out[k]), files: files, qty: qty, qtyBin: qtyBin, qtyDate: qtyFile, descs: descs };
}
function varReasons_() {
  const sh = mdTab_('Variance Reasons');
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 3).getDisplayValues()
    .filter(r => String(r[0]).trim() && !/^(no|n|false|0)$/i.test(String(r[2]).trim()))
    .map(r => [String(r[0]).trim(), String(r[1]).trim() || String(r[0]).trim()]);
}
function varUpdate_(user, p) {
  const who = counter_(user);
  const cases = objs_(SH.VAR, VAR_COLS);
  const c = cases.find(x => x['Case ID'] === String(p.id || ''));
  if (!c) fail_('BAD', 'This variance is not in the log.', 'រកមិនឃើញក្នុងបញ្ជីខុសគ្នា។');
  ['Reason', 'Remark', 'Owner', 'Action'].forEach(k => { const v = p[k.toLowerCase()]; if (v != null) c[k] = clip_(v, k === 'Remark' ? 300 : 60); });
  if (p.status != null) {
    const s = VAR_STATUS.find(x => x.toLowerCase() === String(p.status).toLowerCase());
    if (!s) fail_('BAD', 'Unknown status.');
    if (s === 'Resolved' && !c.Action) fail_('BAD', 'Choose the action before you resolve it.', 'សូមជ្រើសសកម្មភាព មុនបិទ។');
    c['Resolved At'] = s === 'Resolved' ? (isResolved_(c.Status) ? c['Resolved At'] : fmt_(new Date(), 'yyyy-MM-dd HH:mm')) : '';
    var justClosed = s === 'Resolved' && !isResolved_(c.Status);
    c.Status = s;
  }
  c['Updated By'] = name_(who, user);
  writeObjs_(SH.VAR, VAR_COLS, cases);
  // Kim, 15 Dec 2026: an assigned case that is closed gets one "Closed" message; reminders stop (they skip resolved cases).
  if (justClosed && c['Assignee Email']) { try { invNotify_([c], 'closed', {}); } catch (e) { console.log('closed note: ' + e.message); } }
  return { case: c };
}
// Product Master as { MATERIAL: { ppb, kg, desc, uom } }.
let PMM_ = null;
function pm_() {
  if (PMM_) return PMM_;
  const out = {};
  pmList_().forEach(p => { out[p.material.toUpperCase()] = p; });
  return (PMM_ = out);
}
// Sheet text to number: '4,620.00' -> 4620, blank -> 0.
const num_ = v => Number(String(v == null ? '' : v).replace(/,/g, '')) || 0;
const lineKey_ = l => [l.bin || '', l.material, l.batch, l.sloc].join('|').toUpperCase();

// Status history per bin, in the order it was saved (counts only).
function history_() {
  const h = {};
  objs_(SH.CNT, CNT_COLS).filter(r => r.Type === 'Count' && r.Status).forEach(r => { const bn = r['Actual Bin'] || r.Bin; (h[bn] = h[bn] || []).push(r.Status); });
  return h;
}

function boot_(user) {
  const T0 = Date.now(), tm = {}, lap = k => { tm[k] = Date.now() - T0; };
  const who = counter_(user); lap('user');
  psaDailyTrigger_();
  const st = settings_(); lap('set');
  if (!st.hasAddBin) { try { sheet_(SH.SET, SET_COLS).appendRow(['ADD_BIN_ENABLED', 'Yes', 'Yes = anyone can add a bin that is not found when scanning. No = switched off.']); } catch (e) { /* tab not writable */ } }
  const see = seeFn_(who); lap('see');
  // Kim, 22 Dec 2026: at busy times opens queued for up to 45 s. When nobody is limited (ACCESS_OPEN_) the heavy part of the first screen
  // (stock, bins, products, dashboard) is the same for everyone, so it is kept for 60 s and shared. A bin added clears it.
  let sh = null;
  if (!see) { try { const t = cacheGetBig_('BOOTSH2'); if (t) sh = JSON.parse(t); } catch (e) { sh = null; } }
  tm.shared = sh ? 1 : 0;
  if (!sh) {
    const hist = history_(); lap('hist');
    const stock = stock_('').filter(l => !see || see(l.material, l.bin, l.sloc)), per = {}; lap('stock');
    stock.forEach(l => { per[l.bin.toUpperCase()] = (per[l.bin.toUpperCase()] || 0) + 1; });
    const list = bins_().map(b => Object.assign({}, b, { accuracy: accuracyPct(hist[b.bin] || [], st.win), lines: per[b.bin.toUpperCase()] || 0 })); lap('bins');
    const products = pmList_().filter(x => !see || see(x.material)); lap('prod');
    const dash = dash_(stock.length, list.length, see); lap('dash');
    sh = { stock: stock, list: list, products: products, dash: dash, binSrc: binSrc_(), today: todayList(list, st.listSize) };
    if (!see) cachePutBig_('BOOTSH2', JSON.stringify(sh), 60);
  }
  const stock = sh.stock, list = sh.list, products = sh.products, dash = sh.dash;
  return { whSloc: whMap_().sloc, user: { email: user.email, name: who.Name || user.email, fullName: who.FullName || '', admin: !!who.admin, supervisor: /supervisor/i.test(String(who.role || '')), lateOk: lateOk_(who), cmtOk: cmtOk_(who),
      slocs: (who.wh || []).length ? Object.keys(whMap_().sloc).filter(k => (who.wh || []).some(w => w.toLowerCase() === String(whMap_().sloc[k]).toLowerCase())) : [] }, settings: { tolerance: st.tol, addBin: st.addBin, countExtra: true, backDays: st.backDays, psa: !!prop_('PSA_TG_CHAT'), psaStamp: true },
    today: sh.today, bins: list, stock: stock, products: products, binCount: list.length, binSrc: sh.binSrc, dash: dash, ms: tm };
}

// ---------------------------------------------------------------- Bin & Batch label templates (Kim, 23 Dec 2026)
// Shared label designs live as JSON files in Drive (Stock Count Photos > Label Templates). Admins publish; everyone with Stock Count
// can load them, unless 👥 Users › 🔐 Menus hides "stockcount.labels" for that person.
function labelFolder_() {
  const props = PropertiesService.getScriptProperties(), id = props.getProperty('LABEL_FOLDER');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* made again below */ } }
  const root = DriveApp.getFolderById(prop_('SC_FOLDER_ID')), it = root.getFoldersByName('Label Templates');
  const f = it.hasNext() ? it.next() : root.createFolder('Label Templates');
  props.setProperty('LABEL_FOLDER', f.getId());
  return f;
}
function labelAccess_(who) {
  if (who.admin) return;
  if ((who.menusOff || []).indexOf('stockcount.labels') >= 0) fail_('NOACCESS', 'Label templates are not switched on for your account.', 'គណនីរបស់អ្នកមិនទាន់មានសិទ្ធិប្រើគំរូស្ទីគ័រទេ។');
}
const labelMeta_ = f => { try { return JSON.parse(f.getDescription() || '{}'); } catch (e) { return {}; } };
const labelName_ = v => clip_(v, 100).replace(/[\\\/:*?"<>|]/g, '-');
function labelFind_(name) {
  const it = labelFolder_().getFilesByName(name + '.json');
  while (it.hasNext()) { const f = it.next(); if (!f.isTrashed()) return f; }
  return null;
}
function labelList_(user) {
  const who = counter_(user); labelAccess_(who);
  const rows = [], it = labelFolder_().getFiles();
  while (it.hasNext()) {
    const f = it.next(); if (f.isTrashed() || !/\.json$/.test(f.getName())) continue;
    const m = labelMeta_(f);
    rows.push({ name: f.getName().replace(/\.json$/, ''), version: m.version || 1, by: m.by || '', at: m.at || fmt_(f.getLastUpdated(), 'yyyy-MM-dd HH:mm') });
  }
  rows.sort((a, b) => (a.at < b.at ? 1 : -1));
  return { rows: rows, canPublish: !!who.admin };
}
function labelGet_(user, p) {
  const who = counter_(user); labelAccess_(who);
  const f = labelFind_(labelName_(p.name));
  if (!f) fail_('NOTFOUND', 'Template not found.', 'រកមិនឃើញគំរូទេ។');
  const m = labelMeta_(f);
  return { name: f.getName().replace(/\.json$/, ''), version: m.version || 1, by: m.by || '', at: m.at || '', design: f.getBlob().getDataAsString() };
}
function labelSave_(user, p) {
  const who = counter_(user);
  if (!who.admin) fail_('NOACCESS', 'Only an administrator can publish label templates.', 'មានតែអ្នកគ្រប់គ្រងទេដែលអាចផ្សាយគំរូបាន។');
  const name = labelName_(p.name), design = String(p.design || '');
  if (!name) fail_('BAD', 'Enter a template name.');
  if (design.length < 20 || design.length > 8000000) fail_('BAD', 'The design is empty or too big.');
  try { JSON.parse(design); } catch (e) { fail_('BAD', 'The design is not valid.'); }
  let f = labelFind_(name), ver = 1;
  if (f) { ver = (labelMeta_(f).version || 1) + 1; f.setContent(design); } else f = labelFolder_().createFile(name + '.json', design, 'application/json');
  f.setDescription(JSON.stringify({ version: ver, by: who.Name || user.email, at: fmt_(new Date(), 'yyyy-MM-dd HH:mm') }));
  return { name: name, version: ver };
}

// Home numbers: bins, stock lines, movements posted today, and the last 10 movements.
function dash_(lines, bins, see) {
  const today = fmt_(new Date(), 'yyyy-MM-dd');
  const led = objs_(SH.LED, LED_COLS).filter(r => !see || see(r.Material, r.Bin, r.SLOC));   // newest 800 rows are enough for today's numbers and the last 10 movements
  const t = led.filter(r => r.Date === today);
  return { bins: bins, lines: lines, inToday: t.filter(r => r.Type === 'IN').length, outToday: t.filter(r => r.Type === 'OUT').length,
    transferToday: t.filter(r => r.Type === 'TRANSFER OUT').length, recent: led.slice(-10).reverse().map(ledRow_) };
}
const ledRow_ = r => ({ id: r['Txn ID'], date: r.Date, time: r.Time, type: r.Type, bin: r.Bin, material: r.Material, desc: r.Description, batch: r.Batch,
  sloc: r.SLOC, uom: r.UoM, qtyIn: num_(r.In), qtyOut: num_(r.Out), balance: num_(r.Balance), reference: r.Reference, otherBin: r['Other Bin'], remark: r.Remark, user: r.User, reverses: r.Reverses || '', tid: r['Transfer ID'] || '', entered: r['Entered At'] || '' });

// Movements screen: the newest 1,000 ledger rows, oldest first.
// Stock as of a date (Kim, 1 Dec 2026): with p.from (yyyy-MM-dd) every row from that date on, so the phone can undo them.
function ledger_(user, p) {
  const see = seeFn_(counter_(user));
  const from = p && /^\d{4}-\d{2}-\d{2}$/.test(String(p.from || '')) ? String(p.from) : '';
  const rows = objs_(SH.LED, LED_COLS).filter(r => !see || see(r.Material, r.Bin, r.SLOC));
  return { rows: (from ? rows.filter(r => String(r.Date) >= from) : rows.slice(-1000)).map(ledRow_), from: from };
}

// Kim, 22 Dec 2026: a scanned bin that is not in the Bin tab can be added by the user (Settings › ADD_BIN_ENABLED = Yes / No).
function binAdd_(user, p) {
  const who = counter_(user);
  if (!settings_().addBin) fail_('OFF', 'Adding bins is switched off.', 'មុខងារបន្ថែមទីតាំងត្រូវបានបិទ។');
  const code = String(p.bin || '').trim().toUpperCase().replace(/\s+/g, '');
  if (code.length < 3 || code.length > 40 || !/^[A-Z0-9][A-Z0-9._()\/-]*$/.test(code)) fail_('BAD', 'The bin code looks wrong: ' + code, 'កូដទីតាំងមិនត្រឹមត្រូវ។');
  const have = bins_().find(x => x.bin.toUpperCase() === code);
  if (have) return { bin: have, added: false };
  if (pm_()[code]) fail_('BAD', 'That is a material code, not a bin: ' + code, 'នេះជាកូដទំនិញ មិនមែនទីតាំងទេ។');
  const sh = sheet_(SH.BIN, BIN_COLS);
  let head = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getDisplayValues()[0].map(h => String(h).trim());
  ['Added By', 'Added On'].forEach(h => { if (head.indexOf(h) < 0) { sh.getRange(1, head.length + 1).setValue(h).setFontWeight('bold'); head.push(h); } });
  const grp = (who.wh || [])[0] || '', row = head.map(() => '');
  const set = (names, v) => { const i = head.findIndex(h => names.indexOf(h) >= 0); if (i >= 0) row[i] = v; };
  set(['STORAGE BIN', 'Bin'], code); set(['WH Group'], grp); set(['Active'], 'Yes');
  set(['Added By'], who.Name || user.email); set(['Added On'], fmt_(new Date(), 'yyyy-MM-dd HH:mm'));
  sh.getRange(sh.getLastRow() + 1, 1, 1, row.length).setNumberFormat('@').setValues([row]);
  cacheDelBig_('BOOTSH2');
  return { bin: { bin: code, warehouse: '', group: grp, lastCount: '', lastStatus: '', active: true, accuracy: null, lines: 0 }, added: true };
}
function binInfo_(user, code) {
  const see = seeFn_(counter_(user));
  const st = settings_();
  const bin = String(code || '').trim();
  const b = bins_().find(x => x.bin.toUpperCase() === bin.toUpperCase());
  if (!b) fail_('NOBIN', 'Bin not found or not active in Bin Master.', 'រកមិនឃើញទីតាំងនេះក្នុងបញ្ជីទេ។');
  const hist = history_();
  return { bin: b.bin, warehouse: b.warehouse, lastCount: b.lastCount, lastStatus: b.lastStatus,
    accuracy: accuracyPct(hist[b.bin] || [], st.win), lines: stock_(b.bin).filter(l => !see || see(l.material, l.bin, l.sloc)) };
}

// ---------------------------------------------------------------- save a count (all SKU lines of a bin, one submit)
function submit_(user, c) {
  const who = counter_(user);
  // The same count sent twice (slow network, saved on the phone) is answered again, not written again.
  const rk = c.requestId ? 'cnt_' + clip_(c.requestId, 80) : '';
  const done = rk && CacheService.getScriptCache().get(rk);
  if (done) return JSON.parse(done);
  const st = settings_();
  const bin = String(c.bin || '').trim();
  const b = bins_().find(x => x.bin.toUpperCase() === bin.toUpperCase());
  if (!b) fail_('NOBIN', 'Bin not found or not active in Bin Master.', 'រកមិនឃើញទីតាំងនេះក្នុងបញ្ជីទេ។');
  const all = stock_('');
  const stock = all.filter(x => x.bin.toUpperCase() === b.bin.toUpperCase());
  const lines = Array.isArray(c.lines) ? c.lines : [];
  if (!lines.length) fail_('BAD', 'Nothing to count.');
  const rows = [];
  let worst = 'MATCH';
  lines.forEach(l => {
    const bad = validateCount(l);
    if (bad) fail_('BAD', bad);
    let s = findLine_(stock, b.bin, l);
    if (!s && l.extra) { s = extraLine_(b.bin, l); stock.push(s); }   // found in the bin but not on its list (Kim, 25 Dec 2026)
    if (!s) fail_('NOLINE', 'Material ' + l.material + ' is not in this bin.');
    // Any one of Bundle / Kg / Pcs is enough. The book is compared and changed only when the box in the book unit is filled.
    // Damaged part of the count (Kim, 27 Nov, point 7): already included in Bundle / Kg / Pcs; saved apart as Damaged Qty + Damage Type.
    const dm = l.damaged && typeof l.damaged === 'object' ? { bundles: l.damaged.bundles == null ? '' : String(l.damaged.bundles), kg: l.damaged.kg == null ? '' : String(l.damaged.kg), pieces: l.damaged.pieces == null ? '' : String(l.damaged.pieces) } : null;
    const dmg = dm && !(dm.bundles === '' && dm.kg === '' && dm.pieces === '') ? { qty: comparable(dm, s.uom) ? countedQty(dm, s.uom, s.pcsPerBundle) : [dm.bundles && dm.bundles + ' bd', dm.kg && dm.kg + ' kg', dm.pieces && dm.pieces + ' pcs'].filter(Boolean).join(' '), type: clip_(l.damaged.type, 40) || 'Other' } : null;
    if (!comparable(l, s.uom)) { rows.push({ s: s, counted: '', diff: '', status: '', cmp: false, dmg: dmg }); return; }
    const counted = countedQty(l, s.uom, s.pcsPerBundle);
    const diff = counted - s.book;
    const status = statusOf(diff, st.tol);
    if (status === 'SHORT' || (status === 'OVER' && worst !== 'SHORT')) worst = status;
    rows.push({ s: s, counted: counted, diff: diff, status: status, cmp: true, dmg: dmg });
  });
  // No photo rule for now: Kim's Counts tab has no Diff / Status / Photo columns (13 Nov). A photo is still saved when one is sent.

  const real = new Date(), today = fmt_(real, 'yyyy-MM-dd');
  // A count dated back (edited in the Count report) is stamped 23:59 of that day, so it is the latest count of the day.
  const back = String(c.countDate || '').trim() === today ? '' : String(c.countDate || '').trim();
  if (back) {
    if (!(who.admin || /supervisor/i.test(String(who.role || '')) || cmtOk_(who))) fail_('DENIED', 'Only supervisors, reviewers and admins can date a count back.');
    const first = fmt_(new Date(real.getTime() - st.backDays * 864e5), 'yyyy-MM-dd');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(back) || back > today || back < first) fail_('BAD', 'A count can be dated at most ' + st.backDays + ' days back.', 'ការរាប់អាចថយក្រោយបានត្រឹម ' + st.backDays + ' ថ្ងៃ។');
  }
  const now = back ? Utilities.parseDate(back + ' 23:59', Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm') : real;
  const id = 'SC' + fmt_(real, 'yyMMddHHmmss') + '-' + Utilities.getUuid().slice(0, 4).toUpperCase();
  const photo = c.photo ? savePhoto_(id, c.photo) : '';
  const cnt = sheet_(SH.CNT, CNT_COLS);
  const stk = sheet_(SH.STK, STK_COLS);
  // Kim, 25 Dec 2026: the stock tab holds 12,000+ lines, so it is read once and the Counts rows are written in one go.
  // A paper count uploaded by an admin keeps the name of who counted it (Kim, 28 Dec 2026).
  const num = v => (v === '' || v == null ? '' : Number(v)), by = c.paper && who.admin ? clip_(c.paper, 60) + (c.paper === 'Paper' ? '' : ' (paper)') : name_(who, user);
  // Kim, 25 Dec 2026: Actual Bin = where it was counted; SAP Bin = where the stock list has it (another bin when found here).
  const code = v => String(v).replace(/^0+(?=\d)/, '').toUpperCase();
  const sapBin = x => (x.book ? b.bin : [...new Set(all.filter(y => y.book > 0 && x.batch && y.bin.toUpperCase() !== b.bin.toUpperCase() && code(y.material) === code(x.material) && String(y.batch).toUpperCase() === String(x.batch).toUpperCase()).map(y => y.bin))].join(', '));
  appendCounts_(cnt, rows.map((r, i) => { const l = lines[i]; return { id: id, type: 'Count', now: now, bin: b.bin, sapBin: sapBin(r.s), s: back && l.sys != null && l.sys !== '' ? Object.assign({}, r.s, { book: num_(l.sys) }) : r.s, bundles: num(l.bundles), kg: num(l.kg), pieces: num(l.pieces),
    counted: r.counted, diff: r.diff, status: r.status, photo: photo, by: by, remark: clip_(l.remark, 200) + (back ? ' · entered ' + fmt_(real, 'yyyy-MM-dd HH:mm') : ''), note: clip_(c.note, 200),
    dmgQty: r.dmg ? r.dmg.qty : '', dmgType: r.dmg ? r.dmg.type : '' }; }));
  const ix = stockIndex_(stk);
  // latest count replaces the old one in Stock On Hand; Book Qty is not changed by a count; an older day never replaces a newer count
  rows.forEach((r, i) => { if (!back || String(r.s.countDate || '').slice(0, 10) <= back) addCounted_(stk, r.s, lines[i], now, by, ix); });
  if (!back && !c.paper) countMove_(user, stk, ix, all, b.bin, rows, now);
  if (!back) markBin_(b.bin, fmt_(now, 'yyyy-MM-dd HH:mm'), rows.some(r => r.cmp) ? worst : '');
  if (!back) try { taskDoneBin_(user, b.bin, now); } catch (e) { console.error('task done: ' + e); }   // a saved count closes this person's task for the bin
  const res = { id: id, status: worst, lines: rows.map(r => ({ material: r.s.material, desc: r.s.desc, uom: r.s.uom, book: r.s.book, counted: r.cmp ? r.counted : null, diff: r.cmp ? r.diff : null, status: r.status })) };
  if (rk) CacheService.getScriptCache().put(rk, JSON.stringify(res), 21600);
  return res;
}

// Kim, 31 Dec 2026: "i want to recount and use the physical bin ... add the correct material and batch to that bin".
// A saved count of an item the bin's stock list did not have (Book Qty 0) becomes stock of that bin, and a coil leaves
// the bin that listed it. Both are ADJUST rows in the Stock Ledger (Reference CM...). A qty difference on a line the bin
// already has is not touched.
function countMove_(user, sh, ix, all, bin, rows, now) {
  const bare = v => String(v).replace(/^0+(?=\d)/, '').toUpperCase(), today = fmt_(now, 'yyyy-MM-dd');
  const changes = [], taken = new Set();
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(h => String(h).trim());
  const set = (s, old, qty, other) => {
    const row = ix[lineKey_(s)];
    if (!row) return false;
    sh.getRange(row, head.indexOf('Book Qty') + 1).setValue(qty);
    changes.push(Object.assign({}, s, { old: old, now: qty, other: other, row: row }));
    return true;
  };
  rows.forEach(r => {
    const x = r.s, q = r3_(r.counted);
    if (!r.cmp || x.book !== 0 || !(q > 0)) return;
    const coil = isKg_(x.uom) && !!x.batch && bare(x.batch) !== bare(x.material);
    const other = !x.batch ? [] : all.filter(y => y.book > 0 && !taken.has(y) && y.bin.toUpperCase() !== bin.toUpperCase()
      && bare(y.material) === bare(x.material) && String(y.batch).toUpperCase() === String(x.batch).toUpperCase());
    const near = y => Math.abs(y.book - q) <= y.book * 0.1, seen = y => String(y.countDate).slice(0, 10) === today;
    // A coil is one piece: the latest scan wins. A very different qty in a bin counted today is a part, and stays.
    let y = null;
    if (coil && other.length === 1) y = near(other[0]) || !seen(other[0]) ? other[0] : null;
    else {
      const m = other.filter(coil ? near : o => Math.abs(o.book - q) < 0.5 && !seen(o));
      if (m.length === 1) y = m[0];
    }
    if (!set(x, 0, q, y ? y.bin : '')) return;
    if (head.indexOf('Difference') >= 0) sh.getRange(ix[lineKey_(x)], head.indexOf('Difference') + 1).setValue(0);
    if (y) { taken.add(y); set(y, y.book, 0, bin); }
  });
  if (changes.length) applyLedger_(txnId_('CM', now), now, user, changes, 'Moved by count');
}

/** Adds a Stock On Hand row with Book Qty 0 for a batch found during a count that the bin's list does not have. */
function extraLine_(bin, l) {
  const material = clip_(l.material, 40), batch = clip_(l.batch, 40), sloc = clip_(l.sloc, 10);
  const m = pm_()[material.toUpperCase()];
  if (!m) fail_('BAD', 'Material ' + material + ' is not in the Product Master.');
  if (!batch) fail_('BAD', 'Enter the batch number.');
  const s = { bin: bin, material: material, desc: m.desc || '', batch: batch, sloc: sloc, uom: clip_(l.uom, 10) || m.uom || 'PC', pcsPerBundle: m.ppb > 0 ? m.ppb : 1, kgPerPc: m.kg || 0, book: 0 };
  const sh = sheet_(SH.STK, STK_COLS);
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(h => String(h).trim());
  const v = { Bin: bin, Material: material, Description: s.desc, Batch: batch, SLOC: sloc, UoM: s.uom, 'Pcs per Bundle': s.pcsPerBundle, 'Book Qty': 0 };
  sh.getRange(sh.getLastRow() + 1, 1, 1, head.length).setNumberFormat('@').setValues([head.map(h => (v[h] == null ? '' : String(v[h])))]);
  return s;
}

// ---------------------------------------------------------------- apply a physical count to the stock list (Kim, 25 Dec 2026)
// A count never changes Book Qty by itself. An admin reviews the differences and presses Apply: in every bin counted since a
// date, Book Qty becomes what was counted, lines nobody scanned become 0, and a coil (KG) found here leaves the one other bin
// that still lists it. Every change is an ADJUST row in the Stock Ledger and a row in "Apply Log" (old and new qty, who, when);
// the whole Stock On Hand tab is copied first. Apply Log rows can be undone.
const APL_TAB = 'Apply Log';
const APL_COLS = ['Apply ID', 'Date', 'Time', 'User', 'Bin', 'Material', 'Description', 'Batch', 'SLOC', 'UoM', 'Old Qty', 'New Qty', 'Change', 'From Bin', 'Stock Row', 'Undone'];
const applyAdmin_ = user => { const who = counter_(user); if (!who.admin) fail_('DENIED', 'Only an admin can apply a count.', 'មានតែ Admin ទេដែលអាចអនុវត្តការរាប់បាន។'); return who; };
const r3_ = n => Math.round(Number(n) * 1000) / 1000;
function applyRead_() {
  const sh = sheet_(SH.STK, STK_COLS), v = sh.getRange(1, 1, Math.max(sh.getLastRow(), 1), sh.getLastColumn()).getDisplayValues();
  const head = v[0].map(h => String(h).trim()), c = n => head.indexOf(n);
  const rows = v.slice(1).map((r, i) => {
    const g = n => (c(n) < 0 ? '' : String(r[c(n)]).trim());
    return { row: i + 2, bin: g('Bin'), material: g('Material'), desc: g('Description'), batch: g('Batch'), sloc: g('SLOC'), uom: g('UoM') || 'PC',
      book: num_(g('Book Qty')), date: g('Count Date'), time: g('Count Time'), counted: g('Counted Qty') === '' ? '' : num_(g('Counted Qty')) };
  }).filter(x => x.bin);
  return { sh: sh, head: head, rows: rows };
}
// Kim, 31 Dec 2026: "the physical bin is scanned and cannot find the products". A coil found in another bin moves there
// and leaves its old bin, also when something else was counted in the old bin (it counted twice before). A line with a
// Stock In / Out after its count is left for a person, so Apply never brings shipped stock back.
function applyLines_(rows, since, moves) {
  const bare = v => String(v).replace(/^0+(?=\d)/, '').toUpperCase();
  const lot = x => (x.batch ? bare(x.material) + '|' + x.batch.toUpperCase() : '');
  const coil = x => !!x.batch && bare(x.batch) !== bare(x.material);
  const done = x => x.date >= since, bins = {}, counted = {}, lots = {}, after = {};
  rows.forEach(x => { if (done(x)) { bins[x.bin.toUpperCase()] = 1; counted[lineKey_(x)] = 1; } const k = lot(x); if (k && x.book > 0) (lots[k] = lots[k] || []).push(x); });
  const what = x => bare(x.material) + '|' + String(x.batch || '').toUpperCase();
  (moves || []).forEach(m => { (after[what(m)] = after[what(m)] || []).push(m); });
  // Stock in or out of this lot after the time given; in one of the bins given, or in any bin.
  const later = (x, from, at) => (after[what(x)] || []).some(m => m.at > from && (!at || at.indexOf(m.bin.toUpperCase()) >= 0));
  const out = [], taken = {};
  rows.forEach(x => {
    if (!bins[x.bin.toUpperCase()]) return;
    const l = { id: lineKey_(x) + '#' + x.row, row: x.row, bin: x.bin, material: x.material, desc: x.desc, batch: x.batch, sloc: x.sloc, uom: x.uom, book: x.book, now: 0, st: 'gone' };
    if (!done(x)) {
      if (!x.book) return;
      if (counted[lineKey_(x)]) { l.st = 'check'; l.now = x.book; }   // the same line twice in one bin: left as it is
    } else if (x.counted === '') { l.st = 'check'; l.now = x.book; }   // counted in another unit only
    else {
      l.now = r3_(x.counted);
      l.st = l.now === r3_(x.book) ? 'ok' : x.book === 0 ? 'new' : 'qty';
      let y = null;
      if (x.book === 0 && l.now > 0) {
        const kg = /^kg$/i.test(x.uom), other = (lots[lot(x)] || []).filter(o => o.bin.toUpperCase() !== x.bin.toUpperCase());
        const free = other.filter(o => !done(o) && !taken[o.row]), same = free.filter(o => Math.abs(o.book - l.now) < 0.5);
        // A kg line with one other place moves from it. Otherwise only an uncounted line with the very same quantity does.
        y = kg && other.length === 1 ? free[0] || null : same.length === 1 ? same[0] : null;
        if (y) { l.st = 'mv'; l.from = y.bin; }
        else if (kg && coil(x) && other.some(o => done(o) && o.counted > 0 && l.now + o.counted > o.book * 1.1)) { l.st = 'check'; l.why = 'two'; l.now = x.book; }
      }
      if (l.st !== 'ok' && l.st !== 'check') {
        const at = x.date + ' ' + (x.time || '99'), here = [x.bin.toUpperCase()].concat(y ? [y.bin.toUpperCase()] : []);
        if (later(x, at, x.book === 0 && coil(x) ? null : here)) { l.st = 'check'; l.why = 'later'; l.now = x.book; delete l.from; y = null; }
      }
      if (y) { taken[y.row] = 1; l.fromRow = y.row; l.fromBook = y.book; }
    }
    out.push(l);
  });
  return out.filter(l => !(l.st === 'gone' && taken[l.row]));   // shown once, on the line it moves to
}
/** Stock In / Out / Transfer rows of the ledger, without the ones counts and Apply wrote themselves. */
const applyMoves_ = () => objs_(SH.LED, LED_COLS).filter(m => !/^(AP|CM)\d{12}-/.test(String(m.Reference)))
  .map(m => ({ at: m.Date + ' ' + m.Time, bin: String(m.Bin), material: m.Material, batch: m.Batch }));
const applySig_ = lines => Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, lines.map(l => [l.id, l.book, l.now, l.fromRow || '', l.fromBook || ''].join('~')).join('\n'), Utilities.Charset.UTF_8));
const applySince_ = p => (/^\d{4}-\d{2}-\d{2}$/.test(String(p.since || '')) ? String(p.since) : fmt_(new Date(), 'yyyy-MM-dd'));
function applyLast_() {
  const rows = objs_(APL_TAB, APL_COLS).filter(r => !r.Undone);
  if (!rows.length) return null;
  const last = rows[rows.length - 1];
  return { id: last['Apply ID'], at: last.Date + ' ' + last.Time, by: last.User, n: rows.filter(r => r['Apply ID'] === last['Apply ID']).length };
}
function applyPlan_(user, p) {
  applyAdmin_(user);
  const since = applySince_(p), lines = applyLines_(applyRead_().rows, since, applyMoves_());
  return { since: since, lines: lines, sig: applySig_(lines), last: applyLast_() };
}
/** Writes new Book Qty values (row number -> qty) with one read and one write of that column. */
function applyBook_(st, set) {
  const c = st.head.indexOf('Book Qty') + 1, rg = st.sh.getRange(2, c, st.sh.getLastRow() - 1, 1), v = rg.getValues();
  Object.keys(set).forEach(row => { v[row - 2][0] = set[row]; });
  rg.setValues(v);
}
function applyLedger_(id, now, user, changes, remark) {
  ledgerAppend_(changes.map(x => ledgerRow_(txnId_('ADJ', now), now, 'ADJUST', x.bin, x, '', x.now, { In: x.now > x.old ? r3_(x.now - x.old) : '', Out: x.now < x.old ? r3_(x.old - x.now) : '',
    Reference: id, 'Other Bin': x.other || '', Remark: remark, User: user.email, 'Request ID': id + '-' + x.row })));
}
function applyDo_(user, p) {
  const who = applyAdmin_(user), since = applySince_(p), st = applyRead_(), lines = applyLines_(st.rows, since, applyMoves_());
  if (applySig_(lines) !== String(p.sig || '')) fail_('CHANGED', 'Counts or stock changed since you opened this list. Press Refresh and check again.', 'ទិន្នន័យបានប្តូរ។ សូមចុច Refresh ហើយពិនិត្យម្តងទៀត។');
  const skip = {};
  (Array.isArray(p.skip) ? p.skip : []).forEach(k => { skip[k] = 1; });
  const changes = [], byRow = {};
  st.rows.forEach(x => { byRow[x.row] = x; });
  lines.forEach(l => {
    if (l.st === 'ok' || l.st === 'check' || skip[l.id]) return;
    if (l.now !== r3_(l.book)) changes.push(Object.assign({}, byRow[l.row], { old: l.book, now: l.now, other: l.from || '' }));
    if (l.fromRow) changes.push(Object.assign({}, byRow[l.fromRow], { old: l.fromBook, now: 0, other: l.bin }));
  });
  if (!changes.length) fail_('BAD', 'Nothing to apply.');
  const now = new Date(), id = txnId_('AP', now), ss = ss_();
  st.sh.copyTo(ss).setName('Stock before ' + id);
  ss.getSheets().filter(s => s.getName().indexOf('Stock before AP') === 0).sort((a, b) => a.getName().localeCompare(b.getName())).slice(0, -3).forEach(s => ss.deleteSheet(s));
  const log = sheet_(APL_TAB, APL_COLS), by = name_(who, user);
  const rows = changes.map(x => [id, fmt_(now, 'yyyy-MM-dd'), fmt_(now, 'HH:mm'), by, x.bin, x.material, x.desc, x.batch, x.sloc, x.uom, x.old, x.now, r3_(x.now - x.old), x.other, x.row, ''].map(String));
  rowsFor_(log, rows.length);
  log.getRange(log.getLastRow() + 1, 1, rows.length, APL_COLS.length).setNumberFormat('@').setValues(rows);
  const set = {};
  changes.forEach(x => { set[x.row] = x.now; });
  applyBook_(st, set);
  applyLedger_(id, now, user, changes, 'Physical count applied');
  return { id: id, n: changes.length };
}
function applyUndo_(user, p) {
  applyAdmin_(user);
  const id = String(p.id || ''), log = sheet_(APL_TAB, APL_COLS), all = objs_(APL_TAB, APL_COLS), st = applyRead_(), byRow = {};
  st.rows.forEach(x => { byRow[x.row] = x; });
  const set = {}, changes = [], marks = [];
  let skipped = 0;
  const now = new Date(), when = fmt_(now, 'yyyy-MM-dd HH:mm');
  all.forEach((r, i) => {
    if (r['Apply ID'] !== id || r.Undone) return;
    const x = byRow[r['Stock Row']], old = num_(r['Old Qty']), neu = num_(r['New Qty']);
    // Only when the line is still the same one and nothing moved it since.
    if (!x || x.bin !== r.Bin || x.batch !== r.Batch || r3_(x.book) !== r3_(neu)) { skipped++; return; }
    set[x.row] = old; changes.push(Object.assign({}, x, { old: neu, now: old })); marks.push(i + 2);
  });
  if (!changes.length) fail_('BAD', 'Nothing to undo (stock moved since).');
  applyBook_(st, set);
  applyLedger_(id + '-UNDO', now, user, changes, 'Undo of count apply');
  const col = log.getRange(1, 1, 1, log.getLastColumn()).getDisplayValues()[0].map(h => String(h).trim()).indexOf('Undone') + 1;
  const mr = log.getRange(2, col, log.getLastRow() - 1, 1), mv = mr.getValues();
  marks.forEach(row => { mv[row - 2][0] = when; });
  mr.setNumberFormat('@').setValues(mv);
  return { n: changes.length, skipped: skipped };
}

// ---------------------------------------------------------------- stock out (Out Qty per SKU line of a bin)
function out_(user, c) {
  counter_(user);
  const bin = String(c.bin || '').trim();
  const b = bins_().find(x => x.bin.toUpperCase() === bin.toUpperCase());
  if (!b) fail_('NOBIN', 'Bin not found or not active in Bin Master.', 'រកមិនឃើញទីតាំងនេះក្នុងបញ្ជីទេ។');
  const stock = stock_(b.bin);
  const lines = (Array.isArray(c.lines) ? c.lines : []).filter(l => Number(l.outQty) > 0);
  if (!lines.length) fail_('BAD', 'Enter an Out Qty for at least one line.');
  const now = new Date();
  const id = 'OUT' + fmt_(now, 'yyMMddHHmmss') + '-' + Utilities.getUuid().slice(0, 4).toUpperCase();
  const cnt = sheet_(SH.CNT, CNT_COLS);
  const stk = sheet_(SH.STK, STK_COLS);
  const plan = lines.map(l => {
    const s = findLine_(stock, b.bin, l);
    if (!s) fail_('NOLINE', 'Material ' + l.material + ' is not in this bin.');
    const out = Number(l.outQty);
    const bad = outOk(out, s.book);
    if (bad) fail_('BAD', bad);
    return { s: s, out: out };
  });
  plan.forEach(p => {
    appendCount_(cnt, { id: id, type: 'Out', now: now, bin: b.bin, s: p.s, out: p.out, by: user.email, note: clip_(c.note, 200) });
    setBook_(stk, p.s, p.s.book - p.out);   // book qty changes right away
  });
  return { id: id, lines: plan.map(p => ({ material: p.s.material, desc: p.s.desc, out: p.out, after: p.s.book - p.out })) };
}

// Adds rows to Counts, matching each value to its column by header name (new names and the old ones).
// A value whose column is not in the sheet is simply not saved. Without a Note column, the note goes into Remark.
// Kim, 29 Dec 2026: the Counts tab has one Counted Qty column, in the OH UoM. A unit with no Kg per piece (M, ROL ...)
// that was typed in the Kg box is that quantity too.
function isKg_(uom) { return /^(kg|kgs|ton|t)$/i.test(String(uom || '').trim()); }
function oneQty_(r) {
  if (r.counted !== '' && r.counted != null) return r.counted;
  const x = r.s || {};
  return r.kg !== '' && r.kg != null && !isKg_(x.uom) && !Number(x.kgPerPc) ? r.kg : '';
}
// Bundle / Kg / Pcs of a Counts row: from Counted Qty when it is filled, else from the three older columns.
function boxes_(q, uom, bd, kg, pc) {
  if (q === '' || q == null) return [bd || '', kg || '', pc || ''];
  const v = String(num_(q));
  return isKg_(uom) ? ['', v, ''] : ['', '', v];
}
// Kim, 31 Dec 2026: "when new stock count added, please also fill in these 4 columns" (WH Group, Product group, Group L1,
// Group L2 in Counts). WH Group = the counted bin's on the Bin tab, else the SLoc's; the others come from the Product Master.
const GROUP_HEADS = ['wh group', 'product group', 'group l1', 'group l2'];
let CWH_ = null;
function countWh_() {
  if (CWH_) return CWH_;
  const hit = cacheGetBig_('cwh');   // kept 10 minutes so a save stays fast
  if (hit) { try { return (CWH_ = JSON.parse(hit)); } catch (e) { /* read again */ } }
  const w = whMap_();
  CWH_ = { bin: w.bin, sloc: w.sloc };
  cachePutBig_('cwh', JSON.stringify(CWH_), 600);
  return CWH_;
}
function groupCells_(r) {
  try {
    const w = countWh_(), p = pm_()[String(r.s.material || '').trim().toUpperCase()] || {};
    return { 'wh group': w.bin[String(r.bin || '').trim().toUpperCase()] || w.sloc[String(r.s.sloc || '').trim()] || '',
      'product group': p.group3 || p.group2 || p.group || '', 'group l1': p.group1 || '', 'group l2': p.group2 || '' };
  } catch (e) { console.warn('Count groups: ' + e); return {}; }   // a master data problem never stops a count
}
function appendCount_(sh, r) { appendCounts_(sh, [r]); }
function appendCounts_(sh, list) {
  if (!list.length) return;
  scBump_();
  const head = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getDisplayValues()[0].map(h => String(h).trim().toLowerCase());
  if (list.some(r => r.dmgType)) ['Damaged Qty', 'Damage Type'].forEach(h => { if (head.indexOf(h.toLowerCase()) < 0) { sh.getRange(1, head.length + 1).setValue(h); head.push(h.toLowerCase()); } });
  const hasNote = head.indexOf('note') >= 0, groups = GROUP_HEADS.some(h => head.indexOf(h) >= 0);
  const out = list.map(r => {
  const v = {
    'count id': r.id, 'type': r.type, 'date': fmt_(r.now, 'yyyy-MM-dd'), 'time': fmt_(r.now, 'HH:mm'), 'bin': r.bin, 'actual bin': r.bin, 'sap bin': r.sapBin,
    'sku': r.s.material, 'material': r.s.material, 'description': r.s.desc, 'batch no': r.s.batch, 'batch': r.s.batch, 'sloc': r.s.sloc,
    'on hand': r.s.book, 'book qty': r.s.book, 'oh uom': r.s.uom,
    'counted qty bundle': r.bundles, 'bundle': r.bundles, 'counted qty kg': r.kg, 'kg': r.kg, 'counted qty pcs': r.pieces, 'pcs': r.pieces,
    'counted qty': oneQty_(r), 'out qty': r.out, 'diff': r.diff, 'status': r.status, 'photo': r.photo,
    'remark': hasNote ? r.remark : [r.remark, r.note].filter(Boolean).join(' | '), 'note': r.note, 'counted by': r.by,
    'damaged qty': r.dmgQty, 'damage type': r.dmgType,
  };
    if (groups) Object.assign(v, groupCells_(r));
    return head.map(h => (v[h] == null ? '' : v[h]));
  });
  sh.getRange(sh.getLastRow() + 1, 1, out.length, head.length).setValues(out);
}

/**
 * Takes one paper upload back (Kim, 28 Dec 2026): its Counts rows are removed (Remark "Paper P..."), and each of those
 * lines in Stock On Hand gets its latest remaining count again, or none. Admin only.
 */
function countUndo_(user, p) {
  const who = counter_(user);
  if (!who.admin) fail_('DENIED', 'Only an admin can undo an upload.', 'មានតែ Admin ទេដែលអាចដកការបញ្ចូលបាន។');
  const tag = String(p.tag || '');
  if (!/^P\d{12}$/.test(tag)) fail_('BAD', 'Unknown upload.');
  const sh = sheet_(SH.CNT, CNT_COLS), v = sh.getRange(1, 1, Math.max(sh.getLastRow(), 1), Math.max(sh.getLastColumn(), 1)).getDisplayValues();
  const head = v[0].map(h => String(h).trim().toLowerCase()), col = names => { for (const n of names) { const i = head.indexOf(n); if (i >= 0) return i; } return -1; };
  const C = { date: col(['date']), time: col(['time']), bin: col(['actual bin', 'bin']), mat: col(['sku', 'material']), batch: col(['batch no', 'batch']), sloc: col(['sloc']),
    bundles: col(['counted qty bundle', 'bundle']), kg: col(['counted qty kg', 'kg']), pieces: col(['counted qty pcs', 'pcs']), remark: col(['remark']), by: col(['counted by']), one: col(['counted qty']), uom: col(['oh uom', 'uom']) };
  if (C.remark < 0 || C.bin < 0) fail_('BAD', 'The Counts tab has no Remark or Bin column.');
  const cell = (r, k) => (C[k] < 0 ? '' : r[C[k]]), key = r => lineKey_({ bin: cell(r, 'bin'), material: cell(r, 'mat'), batch: cell(r, 'batch'), sloc: cell(r, 'sloc') });
  const mine = [], keys = {};
  for (let i = 1; i < v.length; i++) if (cell(v[i], 'remark').indexOf('Paper ' + tag) >= 0) { mine.push(i); keys[key(v[i])] = 1; }
  if (!mine.length) return { rows: 0 };
  const gone = new Set(mine), last = {};
  for (let i = 1; i < v.length; i++) {
    if (gone.has(i)) continue;
    const k = key(v[i]), at = cell(v[i], 'date') + ' ' + cell(v[i], 'time');
    if (keys[k] && (!last[k] || at >= last[k].at)) last[k] = { at: at, r: v[i] };
  }
  // Removed from the bottom up, rows that stand together in one go.
  for (let j = mine.length - 1; j >= 0;) {
    let n = 1; while (j - n >= 0 && mine[j - n] === mine[j] - n) n++;
    sh.deleteRows(mine[j] - n + 2, n); j -= n;
  }
  scBump_();
  const stk = sheet_(SH.STK, STK_COLS), ix = stockIndex_(stk), lines = {};
  stock_('').forEach(x => { const k = lineKey_(x); if (keys[k] && !lines[k]) lines[k] = x; });
  const top = stk.getRange(1, 1, 1, stk.getLastColumn()).getDisplayValues()[0].map(h => String(h).trim().toLowerCase());
  const COUNT_COLS = ['counted qty bundle', 'counted qty kg', 'counted qty pcs', 'total counted qty kg', 'difference', 'count date', 'count time', 'counted qty', 'counted by'];
  Object.keys(keys).forEach(k => {
    const row = ix[k];
    if (!row) return;
    COUNT_COLS.forEach(n => { const c = top.indexOf(n); if (c >= 0) stk.getRange(row, c + 1).setValue(''); });
    const prev = last[k], line = lines[k];
    if (!prev || !line) return;
    const at = Utilities.parseDate(prev.at, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
    const [bd, kg, pc] = boxes_(cell(prev.r, 'one'), cell(prev.r, 'uom') || line.uom, cell(prev.r, 'bundles'), cell(prev.r, 'kg'), cell(prev.r, 'pieces'));
    addCounted_(stk, line, { bundles: bd, kg: kg, pieces: pc }, at, cell(prev.r, 'by'), ix);
  });
  return { rows: mine.length };
}

// ---------------------------------------------------------------- digital stock card: In / Out / Transfer + history
const activeBin_ = code => {
  const bin = String(code || '').trim();
  const b = bins_().find(x => x.bin.toUpperCase() === bin.toUpperCase());
  if (!b) fail_('NOBIN', 'Bin not found or not active in Bin Master: ' + bin, 'រកមិនឃើញទីតាំងនេះក្នុងបញ្ជីទេ៖ ' + bin);
  return b;
};
// A phone with an old stock list sends no SLoc (or the list had none): take the bin's one line of that material and batch.
// Kim, 26 Dec 2026: five Stock OUT were refused after the SLoc column was filled.
const findLine_ = (stock, bin, l) => {
  const t = v => String(v || '').trim(), key = x => lineKey_({ bin: bin, material: t(x.material), batch: t(x.batch), sloc: t(x.sloc) });
  const hit = stock.find(x => key(x) === key(l));
  if (hit) return hit;
  const same = stock.filter(x => key(Object.assign({}, x, { sloc: '' })) === key(Object.assign({}, l, { sloc: '' })) && (!t(l.sloc) || !t(x.sloc)));
  return same.length === 1 ? same[0] : undefined;
};
const txnId_ = (prefix, now) => prefix + fmt_(now, 'yyMMddHHmmss') + '-' + Utilities.getUuid().slice(0, 4).toUpperCase();

// A request already posted (the user tapped Save twice, or the phone re-sent a saved movement) is answered again, not posted again.
// Only the ledger rows whose cell in column `col` matches (TextFinder in the sheet), so a save doesn't read the whole ledger
// (Kim, 16 Dec 2026: "saving is slow").
function ledFind_(col, text, regex) {
  const sh = sheet_(SH.LED, LED_COLS), last = sh.getLastRow(), lc = sh.getLastColumn();
  if (last < 2) return [];
  const head = sh.getRange(1, 1, 1, lc).getDisplayValues()[0].map(h => String(h).trim()), c = head.indexOf(col);
  if (c < 0) return [];
  const tf = sh.getRange(2, c + 1, last - 1, 1).createTextFinder(text).matchEntireCell(true).matchCase(false);
  if (regex) tf.useRegularExpression(true);
  const hits = tf.findAll().map(rg => rg.getRow());
  if (!hits.length) return [];
  // One read for all hits (Kim, 24 Dec 2026): one getRange per hit took ~1 s each, so a word that many rows share ("First Time Stock In") made a save take minutes.
  const lo = Math.min.apply(null, hits), hi = Math.max.apply(null, hits), blk = hits.length > 3 ? sh.getRange(lo, 1, hi - lo + 1, lc).getDisplayValues() : null;
  return hits.map(row => { const r = blk ? blk[row - lo] : sh.getRange(row, 1, 1, lc).getDisplayValues()[0], o = {};
    head.forEach((h, i) => { o[h] = String(r[i] == null ? '' : r[i]).trim(); }); return o; });
}
function posted_(requestId) {
  const id = clip_(requestId, 80);
  if (!id) fail_('BAD', 'Missing request id.');
  const rows = ledFind_('Request ID', id).filter(r => r['Request ID'] === id);
  return rows.length ? { id: rows[0]['Transfer ID'] || rows[0]['Txn ID'], balance: num_(rows[0].Balance), duplicate: true } : null;
}

// Adds ledger rows in one write, matched to the sheet's columns by header name.
// Kim, 16 Dec 2026: screens show a new movement within ~10 s. Every save bumps one number; phones ask for only that number
// every 8 s (tiny call) and reload the data only when it changed.
function scVer_() { const c = CacheService.getScriptCache(), v = c.get('SC_VER'); if (v) return v; const p = prop_('SC_VER') || '0'; c.put('SC_VER', p, 21600); return p; }
function scBump_() { const v = String(Date.now()); try { PropertiesService.getScriptProperties().setProperty('SC_VER', v); CacheService.getScriptCache().put('SC_VER', v, 21600); } catch (e) { /* the next save bumps it */ } }
function ledgerAppend_(rows) {
  scBump_();
  const sh = sheet_(SH.LED, LED_COLS);
  const head = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getDisplayValues()[0].map(h => String(h).trim());
  LED_COLS.filter(c => head.indexOf(c) < 0 && rows.some(r => r[c] != null && r[c] !== '')).forEach(c => { sh.getRange(1, head.length + 1).setValue(c); head.push(c); });
  rowsFor_(sh, rows.length);
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, head.length).setValues(rows.map(r => head.map(h => (r[h] == null ? '' : r[h]))));
}
/** A write past the last row of a tab fails, so rows are added first. */
function rowsFor_(sh, n) {
  const short = sh.getLastRow() + n - sh.getMaxRows();
  if (short > 0) sh.insertRowsAfter(sh.getMaxRows(), short);
}
const ledgerRow_ = (id, now, type, bin, s, qty, balance, extra) => Object.assign({ 'Txn ID': id, Date: fmt_(now, 'yyyy-MM-dd'), Time: fmt_(now, 'HH:mm'), Type: type,
  Bin: bin, Material: s.material, Description: s.desc, Batch: s.batch, SLOC: s.sloc, UoM: s.uom,
  In: type === 'IN' || type === 'TRANSFER IN' ? qty : '', Out: type === 'OUT' || type === 'TRANSFER OUT' ? qty : '', Balance: balance }, extra);

// A new stock line in a bin. The material must be in Stock On Hand or in the Product Master (description, unit and
// pcs per bundle are copied); only an admin may bring in a material neither list has, and must give its description and unit.
function newLine_(who, bin, p, hold) {
  const material = clip_(p.material, 40);
  if (!material) fail_('BAD', 'Choose a stock line or enter the material code.');
  const known = stock_('').find(x => x.material.toUpperCase() === material.toUpperCase());
  const m = pm_()[material.toUpperCase()];
  if (!known && !m && !who.admin) fail_('NOMAT', 'Material ' + material + ' is not in the Product Master. Ask an admin to add it.', 'សម្ភារៈ ' + material + ' មិនមានក្នុង Product Master ទេ។ សូមស្នើអ្នកគ្រប់គ្រងបន្ថែម។');
  const desc = known ? known.desc : m && m.desc ? m.desc : clip_(p.desc, 120);
  if (!desc) fail_('BAD', 'Enter the description for a new material.');
  const s = { bin: bin, material: known ? known.material : m ? m.material : material, desc: desc, batch: clip_(p.batch, 40), sloc: clip_(p.sloc, 20),
    uom: known ? known.uom : (m && m.uom) || clip_(p.uom, 10).toUpperCase() || 'PC',
    pcsPerBundle: known ? known.pcsPerBundle : (m && m.ppb) || 1, kgPerPc: m ? m.kg : 0, book: 0 };
  if (!hold) sheet_(SH.STK, STK_COLS).appendRow([s.bin, s.material, s.desc, s.batch, s.sloc, s.uom, s.pcsPerBundle, 0]);
  return s;
}

// Late entry (Kim, 7 Dec 2026, mockup A https://claude.ai/artifact/9KBbcAAjTbZVCFg3VqvRiK): an Admin or Reviewer may give a
// Stock IN / OUT a posting date up to LATE_DAYS back (a DN the team forgot to scan). The ledger row gets that Date, Time 23:59
// (last of that day) and Entered At = the real save time; stock "as of" any day then counts it on the right day.
const LATE_DAYS = 7;
const lateOk_ = who => !!who && (!!who.admin || /review/i.test(String(who.role || '')));
function lateDate_(who, p) {
  const d = String(p.postDate || '').trim(), today = fmt_(new Date(), 'yyyy-MM-dd');
  if (!d || d === today) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) fail_('BAD', 'Posting date is not a date.');
  if (!lateOk_(who)) fail_('DENIED', 'Only an Admin or Reviewer can change the posting date.', 'មានតែ Admin ឬ Reviewer ទេដែលអាចប្តូរថ្ងៃ Post បាន។');
  if (d > today) fail_('BAD', 'Posting date cannot be in the future.', 'ថ្ងៃ Post មិនអាចនៅថ្ងៃខាងមុខបានទេ។');
  if (d < fmt_(new Date(Date.now() - LATE_DAYS * 864e5), 'yyyy-MM-dd')) fail_('BAD', 'Posting date can be at most ' + LATE_DAYS + ' days back.', 'ថ្ងៃ Post អាចថយក្រោយបានត្រឹម ' + LATE_DAYS + ' ថ្ងៃ។');
  return d;
}
// A ledger row of this stock line. Rows written before the SLoc column was filled have none (Kim, 26 Dec 2026).
function ledSame_(r, s) {
  const key = sloc => lineKey_({ bin: s.bin, material: s.material, batch: s.batch, sloc: sloc });
  return lineKey_({ bin: r.Bin, material: r.Material, batch: r.Batch, sloc: r.SLOC || s.sloc }) === key(s.sloc) || (!s.sloc && lineKey_({ bin: r.Bin, material: r.Material, batch: r.Batch, sloc: '' }) === key(''));
}
// The lowest end-of-day balance of a line from day d to yesterday (today's balance minus the movements after each day).
function lowSince_(s, bin, d) {
  const line = Object.assign({}, s, { bin: bin }), net = {};
  objs_(SH.LED, LED_COLS).forEach(r => { if (String(r.Date) <= d) return;
    if (!ledSame_(r, line)) return;
    net[r.Date] = (net[r.Date] || 0) + num_(r.In) - num_(r.Out); });
  let bal = Number(s.book) || 0, low = bal;
  Object.keys(net).sort().reverse().forEach(day => { bal -= net[day]; if (bal < low) low = bal; });   // balance at the end of the day before 'day'
  return low;
}

// Stock IN or Stock OUT on one line of a bin. Reference document is optional (field hidden, Kim 20 Nov 2026).
// Stock IN basket (Kim, 18 Dec 2026): every line in one request, one lock. Each line gets its own result, so a
// DN_USED or a bad line does not stop the others. Same requestId = same post, so a retry never doubles a line.
function moveBatch_(user, p) {
  const lines = Array.isArray(p.lines) ? p.lines.slice(0, 80) : [];
  if (!lines.length) fail_('BAD', 'No lines to save.');
  // Kim, 19 Dec 2026: the lock is taken PER LINE, not for the whole batch, so a 21-line save no longer blocks everyone else
  // (other phones got "Too many people saving"). Each line is idempotent by its request id.
  return { results: lines.map(line => {
    try { return { ok: true, res: withLock_(() => move_(user, line || {})) }; }
    catch (e) { const m = /^([A-Z_]+):\s*([\s\S]*)$/.exec(String(e.message || '')); return { ok: false, code: m ? m[1] : 'ERR', message: m ? m[2] : String(e.message || '') }; }
  }) };
}
function move_(user, p) {
  const who = counter_(user);
  const dup = posted_(p.requestId);
  if (dup) return dup;
  const type = String(p.type || '').toUpperCase();
  if (type !== 'IN' && type !== 'OUT') fail_('BAD', 'Unknown movement type.');
  const reference = clip_(p.reference, 60);
  const b = activeBin_(p.bin);
  let s = findLine_(stock_(b.bin), b.bin, p);
  // Kim, 26 Dec 2026: Stock Out of a batch the stock list has none of (the real label differs from SAP) is allowed; it goes below 0.
  const other = type === 'OUT' && !!p.otherBatch && (!s || !(s.book > 0));
  if (!s && type === 'OUT' && !other) fail_('NOLINE', 'This material and batch is not in this bin.', 'សម្ភារៈ និងបាច់នេះមិនមានក្នុងទីតាំងនេះទេ។');
  if (reference && !p.confirmDup && !/^first time stock in$/i.test(reference)) {   // a plain label, not a delivery document: nothing to repeat-check   // Kim, 16 Dec: DN + Material + Qty seen before = warning; the phone asks, then resends with confirmDup
    const r0 = String(reference).trim().replace(/^0+/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const led = r0 ? ledFind_('Reference', '0*' + r0, true) : [], revd = {};
    const mat = s ? s.material : String(p.material || ''), M = v => String(v || '').trim().toUpperCase().replace(/^0+/, '');
    led.forEach(r => { if (r['Txn ID'] && r.Type === type && M(r.Material) === M(mat) && ledFind_('Reverses', r['Txn ID']).length) revd[r['Txn ID']] = 1; });   // a reversed line doesn't count
    const hit = dnUsed(led.map(r => ({ id: r['Txn ID'], type: r.Type, bin: r.Bin, material: r.Material, reference: r.Reference, date: r.Date, time: r.Time, qty: r.Type === 'IN' ? r.In : r.Out, uom: r.UoM, user: r.User })),
      revd, reference, type, mat, p.qty);
    if (hit) fail_('DN_USED', 'Stock ' + type + ' with DN ' + reference + ', material ' + mat + ' and qty ' + p.qty + ' was already saved (' + hit.date + ' ' + hit.time + ', bin ' + hit.bin + ', ' + hit.user + ', ' + hit.id + ').',
      'ស្តុក ' + (type === 'IN' ? 'ចូល' : 'ចេញ') + ' DN ' + reference + ' សម្ភារៈ ' + mat + ' ចំនួន ' + p.qty + ' បានរក្សាទុករួចហើយ (' + hit.date + ' ' + hit.time + ', ទីតាំង ' + hit.bin + ', ' + hit.user + ', ' + hit.id + ')។');
  }
  const late = lateDate_(who, p);
  if (late && type === 'OUT' && !other && lowSince_(s, b.bin, late) - Number(p.qty) < 0)
    fail_('BAD', 'On ' + late + ' or a day after it this bin had less stock than that. Check the date and quantity.', 'នៅថ្ងៃ ' + late + ' ឬថ្ងៃក្រោយ ស្តុកក្នុងទីតាំងនេះតិចជាងចំនួននេះ។ សូមពិនិត្យថ្ងៃ និងចំនួន។');
  const pmU = s ? '' : ((pm_()[String(p.material || '').toUpperCase()] || {}).uom || '');
  const bad = moveOk(other ? 'IN' : type, p.qty, s ? s.book : 0, s ? s.uom : (pmU || p.uom || 'PC'));
  if (bad) fail_('BAD', bad);
  if (!s) s = newLine_(who, b.bin, p);
  const qty = Number(p.qty), now = new Date(), id = txnId_(type === 'IN' ? 'IN' : 'OUT', now), balance = balanceAfter(type, qty, s.book);
  const lateCols = late ? { Date: late, Time: '23:59', 'Entered At': fmt_(now, 'yyyy-MM-dd HH:mm') } : {};
  ledgerAppend_([ledgerRow_(id, now, type, b.bin, s, qty, balance, Object.assign({ Reference: reference, Remark: clip_(p.remark, 200), User: name_(who, user), 'Request ID': clip_(p.requestId, 80) }, lateCols))]);
  setBook_(sheet_(SH.STK, STK_COLS), s, balance);
  return { id: id, balance: balance, uom: s.uom };
}

// ---- Move queue (Kim, 24 Dec 2026): saves are ACCEPTED at once, posted in order ----
// A phone no longer waits in the one script lock. Its Stock IN / OUT lines are first written to the "Move Queue" tab (no lock, about 1 s),
// then whoever holds the lock posts the queue in order (move_ is unchanged: same checks, same ledger). A 1-minute trigger finishes
// anything left. The line's requestId is the key: sent twice, it is queued once and posted once. The phone asks qStatus for the outcome.
const MQ_COLS = ['Request ID', 'Queued At', 'User', 'Payload', 'Status', 'Result', 'Tries'];
const mqSheet_ = () => sheet_(SH.MQ, MQ_COLS);
function mqTrigger_() {
  if (prop_('MQ_TRIG')) return;
  try {
    if (!ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'mqTick')) ScriptApp.newTrigger('mqTick').timeBased().everyMinutes(1).create();
    PropertiesService.getScriptProperties().setProperty('MQ_TRIG', '1');
  } catch (e) { console.warn('Move queue trigger: ' + e); }
}
function mqEnqueue_(user, lines) {
  counter_(user);   // not allowed to count = refused now, not later
  mqTrigger_();
  const sh = mqSheet_(), last = sh.getLastRow(), have = {};
  if (last > 1) sh.getRange(2, 1, last - 1, 1).getValues().forEach(r => { have[String(r[0])] = 1; });
  const now = fmt_(new Date(), 'yyyy-MM-dd HH:mm:ss'), u = JSON.stringify(Object.assign({}, user, { session: undefined }));
  lines.forEach(p => {
    const id = clip_(p && p.requestId, 80);
    if (!id) fail_('BAD', 'Missing request id.');
    if (have[id]) return;
    have[id] = 1;
    sh.appendRow([id, now, u, JSON.stringify(p), 'NEW', '', 0]);   // appendRow is atomic: two phones never overwrite each other
  });
}
/** Posts queued lines oldest first, one lock turn per line, until the queue is empty or `ms` has passed. */
function mqNote_(text) {   // a short reason on the oldest waiting row (Result column), so a stuck queue explains itself
  try {
    const sh = mqSheet_(), last = sh.getLastRow();
    if (last < 2) return;
    const st = sh.getRange(2, 5, last - 1, 1).getValues(), i = st.findIndex(r => r[0] === 'NEW');
    if (i >= 0) sh.getRange(i + 2, 6).setValue(fmt_(new Date(), 'HH:mm:ss') + ' ' + text);
  } catch (e) { /* nothing more to do */ }
}
function mqDrain_(ms, firstWait) {
  try { return mqDrain2_(ms, firstWait); } catch (e) { mqNote_('error: ' + String(e && e.message || e).slice(0, 150)); throw e; }
}
function mqDrain2_(ms, firstWait) {
  const t0 = Date.now(), lock = LockService.getScriptLock();
  let n = 0;
  while (Date.now() - t0 < ms) {
    if (!lock.tryLock(n ? 3000 : firstWait)) { if (!n) mqNote_('waiting: another save or job holds the lock'); break; }
    try {
      const sh = mqSheet_(), last = sh.getLastRow();
      if (last < 2) break;
      const vals = sh.getRange(2, 1, last - 1, 7).getValues(), i = vals.findIndex(r => r[4] === 'NEW');
      if (i < 0) break;
      const r = vals[i], row = i + 2;
      let res, st = 'DONE';
      try { res = { ok: true, res: move_(JSON.parse(r[2]), JSON.parse(r[3])) }; }
      catch (e) {
        const m = /^([A-Z_]+):\s*([\s\S]*)$/.exec(String(e.message || ''));
        if (m) { res = { ok: false, code: m[1], message: m[2] }; st = 'ERR'; }
        else {
          const tries = Number(r[6]) + 1;   // a hiccup of Google's services: try again, up to 3 times
          if (tries < 3) { sh.getRange(row, 7).setValue(tries); n++; continue; }
          res = { ok: false, code: 'SERVER', message: String(e.message || e) }; st = 'ERR';
        }
      }
      sh.getRange(row, 5, 1, 2).setValues([[st, JSON.stringify(res)]]);
      n++;
    } finally { lock.releaseLock(); }
  }
  return n;
}
function mqStatus_(ids) {
  const sh = mqSheet_(), last = sh.getLastRow(), out = {}, want = {};
  ids.forEach(i => { want[String(i)] = 1; });
  if (last < 2) return out;
  sh.getRange(2, 1, last - 1, 6).getValues().forEach(r => { const id = String(r[0]); if (want[id]) out[id] = { s: r[4], r: r[5] ? JSON.parse(r[5]) : null }; });
  return out;
}
/** Queue the lines, post what we can inside a few seconds, answer each line: posted, refused, or still queued. */
function mqRun_(user, lines) {
  if (!lines.length) fail_('BAD', 'No lines to save.');
  mqEnqueue_(user, lines);
  mqDrain_(8000, 5000);
  const st = mqStatus_(lines.map(l => clip_(l.requestId, 80)));
  return lines.map(l => {
    const x = st[clip_(l.requestId, 80)];
    if (x && x.s === 'DONE' && x.r) return x.r;
    if (x && x.s === 'ERR' && x.r) return x.r;
    return { ok: true, res: { queued: true } };
  });
}
/** Time trigger, every minute: post whatever is still waiting, then drop finished rows older than 2 days. */
function mqTick() {
  mqDrain_(50000, 20000);
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    const sh = mqSheet_(), last = sh.getLastRow();
    if (last < 2) return;
    const cut = fmt_(new Date(Date.now() - 2 * 86400000), 'yyyy-MM-dd HH:mm:ss'), v = sh.getRange(2, 1, last - 1, 5).getValues();
    let k = 0;
    while (k < v.length && v[k][4] !== 'NEW' && String(v[k][1]) < cut) k++;
    if (k) sh.deleteRows(2, k);
  } finally { lock.releaseLock(); }
}

// Moves stock of one line to another bin. Everything is checked first; then both ledger rows are written in one write
// (one Transfer ID), then the two balances. Runs under the script lock, so two phones cannot move the same stock at once.
function transfer_(user, p) {
  const who = counter_(user);
  const dup = posted_(p.requestId);
  if (dup) return dup;
  const from = activeBin_(p.bin);
  const badBin = transferOk(from.bin, p.toBin);
  if (badBin) fail_('BAD', badBin);
  const to = activeBin_(p.toBin);
  if (isPsa_(to) && prop_('PSA_TG_CHAT')) fail_('BAD', to.bin + ' is a PSA bin. Use Bin to PSA.', to.bin + ' ជាទីតាំង PSA។ សូមប្រើ Bin ទៅ PSA។');
  let s = findLine_(stock_(from.bin), from.bin, p);
  // Kim, 2 Jan 2027: like Stock Out, a batch the stock list has none of can still be moved; the source goes below 0.
  const other = !!p.otherBatch && (!s || !(s.book > 0)), fresh = !s;
  if (!s && !other) fail_('NOLINE', 'This material and batch is not in the source bin.', 'សម្ភារៈ និងបាច់នេះមិនមានក្នុងទីតាំងដើមទេ។');
  if (!s) s = newLine_(who, from.bin, p, true);
  const bad = moveOk(other ? 'IN' : 'TRANSFER', p.qty, s.book, s.uom);
  if (bad) fail_('BAD', bad);
  const qty = Number(p.qty), now = new Date(), tid = txnId_('TR', now);
  const stk = sheet_(SH.STK, STK_COLS);
  if (fresh) stk.appendRow([s.bin, s.material, s.desc, s.batch, s.sloc, s.uom, s.pcsPerBundle, 0]);
  let d = findLine_(stock_(to.bin), to.bin, s);
  if (!d) { d = Object.assign({}, s, { bin: to.bin, book: 0 }); stk.appendRow([d.bin, d.material, d.desc, d.batch, d.sloc, d.uom, d.pcsPerBundle, 0]); }
  const fromBal = balanceAfter('TRANSFER OUT', qty, s.book), toBal = balanceAfter('TRANSFER IN', qty, d.book);
  const extra = other => ({ Reference: clip_(p.reference, 60), 'Other Bin': other, 'Transfer ID': tid, Remark: clip_(p.remark, 200), User: name_(who, user), 'Request ID': clip_(p.requestId, 80) });
  ledgerAppend_([ledgerRow_(tid + '-O', now, 'TRANSFER OUT', from.bin, s, qty, fromBal, extra(to.bin)),
    ledgerRow_(tid + '-I', now, 'TRANSFER IN', to.bin, d, qty, toBal, extra(from.bin))]);
  setBook_(stk, s, fromBal);
  setBook_(stk, d, toBal);
  return { id: tid, balance: fromBal, toBalance: toBal, toBin: to.bin, uom: s.uom };
}

// ---------------------------------------------------------------- Transfer to PSA (Kim, 30 Dec 2026)
// Bin to Production Supply Area (the destination bin has WH Group "PSA"): photos of the goods and the receiver's signature are
// required, and they go with a summary to the Telegram group "ISI Bin to PSA" (Script property PSA_TG_CHAT, set by running
// psaTelegramConnect once; the app shows Bin to PSA only after that). The stock is posted first, under the lock; Drive and
// Telegram run after the lock, so nobody else waits on them. Sending the same request again only re-sends what is missing.
const PSA_COLS = ['Transfer ID', 'Request ID', 'Date', 'Time', 'From Bin', 'To PSA Bin', 'Items', 'Receiver', 'Sent By', 'Remark', 'Photos', 'Signature', 'Telegram', 'Check'];
const isPsa_ = b => String((b && b.group) || '').trim().toUpperCase() === 'PSA';
const PSA_IMG = /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/;
function psaTransfer_(user, p) {
  const photos = (Array.isArray(p.photos) ? p.photos : []).slice(0, 4).map(String), sign = String(p.signature || '');
  if (!photos.length || !photos.every(x => PSA_IMG.test(x))) fail_('BAD', 'Take a photo of the goods.', 'សូមថតរូបទំនិញ។');
  if (!PSA_IMG.test(sign)) fail_('BAD', 'The receiver must sign.', 'អ្នកទទួលត្រូវចុះហត្ថលេខា។');
  if (photos.concat([sign]).some(x => x.length > MAX_PHOTO_BYTES * 1.4)) fail_('BAD', 'Photo is too large. Try again.');
  const t = withLock_(() => psaPost_(user, p));
  const out = { id: t.id, toBin: t.to, lines: t.items.split('\n').length, sent: t.telegram === 'Sent' };
  if (out.sent) return out;
  const cache = CacheService.getScriptCache(), ck = 'psa_' + t.rid;
  if (cache.get(ck)) { out.reason = 'Still sending. Wait a minute, then try again.'; return out; }
  cache.put(ck, '1', 120);
  try {
    let urls = t.photos, signUrl = t.signature;
    if (!urls) {   // Drive keeps a copy; a Drive problem never stops the Telegram message
      try { urls = photos.map((x, i) => savePhoto_('PSA_' + t.id + '_' + (i + 1), x)).join('\n'); signUrl = savePhoto_('PSA_' + t.id + '_sign', sign); }
      catch (e) { console.log('psa photo: ' + e.message); }
    }
    const reason = psaTg_(psaText_(t), p.stamped ? photos : photos.concat([sign]));   // stamped photos already carry the signature
    out.sent = !reason; if (reason) out.reason = reason;
    withLock_(() => psaMark_(t.rid, { Photos: urls, Signature: signUrl, Telegram: reason ? 'Not sent: ' + reason : 'Sent' }));
  } finally { cache.remove(ck); }
  return out;
}
// Posts every line of the request in one ledger write and records it in the "PSA Transfers" tab. Runs under the script lock.
function psaPost_(user, p) {
  const who = counter_(user), rid = clip_(p.requestId, 60);
  if (!rid) fail_('BAD', 'Missing request id.');
  const receiver = clip_(p.receiver, 60);
  if (!receiver) fail_('BAD', 'Enter the receiver name.', 'សូមបញ្ចូលឈ្មោះអ្នកទទួល។');
  const lines = Array.isArray(p.lines) ? p.lines : [];
  if (!lines.length || lines.length > 20) fail_('BAD', 'Add 1 to 20 items.');
  const check = [p.toBin].concat(lines.map(l => [l.material, l.batch, l.sloc, Number(l.qty)].join('|'))).join(';').toUpperCase();
  const old = objs_(SH.PSA, PSA_COLS).find(r => r['Request ID'] === rid);
  if (old) {
    if (old.Check !== check) fail_('BAD', 'Your first try was already saved (' + old['Transfer ID'] + '). Check the stock card before moving again.', 'ការព្យាយាមមុនបានរក្សាទុករួចហើយ (' + old['Transfer ID'] + ')។');
    return { id: old['Transfer ID'], rid: rid, date: old.Date, time: old.Time, from: old['From Bin'], to: old['To PSA Bin'], items: old.Items, receiver: old.Receiver,
      by: old['Sent By'], remark: old.Remark, photos: old.Photos, signature: old.Signature, telegram: old.Telegram };
  }
  if (posted_(rid + '-1')) fail_('BAD', 'This transfer was already saved. Check the stock card.');
  const from = activeBin_(p.bin), badBin = transferOk(from.bin, p.toBin);
  if (badBin) fail_('BAD', badBin);
  const to = activeBin_(p.toBin);
  if (!isPsa_(to)) fail_('BAD', to.bin + ' is not a PSA bin.', to.bin + ' មិនមែនជាទីតាំង PSA ទេ។');
  // Check every line first, then write.
  const src = stock_(from.bin), dst = stock_(to.bin), left = new Map(), got = new Map(), fresh = [];
  const plan = lines.map(l => {
    let s = findLine_(src, from.bin, l);
    const other = !!l.otherBatch && (!s || !(s.book > 0));   // as in transfer_
    if (!s && !other) fail_('NOLINE', 'This material and batch is not in the source bin.', 'សម្ភារៈ និងបាច់នេះមិនមានក្នុងទីតាំងដើមទេ។');
    if (!s) { s = newLine_(who, from.bin, l, true); src.push(s); fresh.push(s); }
    const k = lineKey_(s), have = left.has(k) ? left.get(k) : s.book, bad = moveOk(other ? 'IN' : 'TRANSFER', l.qty, have, s.uom);
    if (bad) fail_('BAD', s.material + ' ' + s.batch + ': ' + bad);
    let d = findLine_(dst, to.bin, s);
    if (!d) { d = Object.assign({}, s, { bin: to.bin, book: 0 }); dst.push(d); fresh.push(d); }
    const qty = Number(l.qty), kd = lineKey_(d), fromBal = balanceAfter('TRANSFER OUT', qty, have), toBal = balanceAfter('TRANSFER IN', qty, got.has(kd) ? got.get(kd) : d.book);
    left.set(k, fromBal); got.set(kd, toBal);
    return { s: s, d: d, qty: qty, fromBal: fromBal, toBal: toBal };
  });
  const now = new Date(), asked = String(p.transferId || ''), by = name_(who, user), remark = clip_(p.remark, 150), rows = [];
  const tid = /^TR\d{12}-[0-9A-F]{4}$/.test(asked) ? asked : txnId_('TR', now);   // the phone's number is already on the photos
  plan.forEach((x, i) => {   // one Transfer ID per item, so one item can be reversed on its own
    const id = plan.length > 1 ? tid + '-' + (i + 1) : tid;
    const extra = other => ({ Reference: '', 'Other Bin': other, 'Transfer ID': id, Remark: clip_('PSA · received by ' + receiver + (remark ? ' · ' + remark : ''), 200), User: by, 'Request ID': rid + '-' + (i + 1) });
    rows.push(ledgerRow_(id + '-O', now, 'TRANSFER OUT', from.bin, x.s, x.qty, x.fromBal, extra(to.bin)),
      ledgerRow_(id + '-I', now, 'TRANSFER IN', to.bin, x.d, x.qty, x.toBal, extra(from.bin)));
  });
  const stk = sheet_(SH.STK, STK_COLS);
  fresh.forEach(d => stk.appendRow([d.bin, d.material, d.desc, d.batch, d.sloc, d.uom, d.pcsPerBundle, 0]));
  ledgerAppend_(rows);
  const t = { id: tid, rid: rid, date: fmt_(now, 'yyyy-MM-dd'), time: fmt_(now, 'HH:mm'), from: from.bin, to: to.bin,
    items: plan.map(x => (x.s.desc || x.s.material).replace(/\n/g, ' ') + ', batch ' + x.s.batch + ': ' + psaNum_(x.qty) + ' ' + x.s.uom).join('\n'),
    receiver: receiver, by: by, remark: remark, photos: '', signature: '', telegram: '' };
  const log = sheet_(SH.PSA, PSA_COLS);
  const row = { 'Transfer ID': tid, 'Request ID': rid, Date: t.date, Time: t.time, 'From Bin': t.from, 'To PSA Bin': t.to, Items: t.items, Receiver: receiver, 'Sent By': by, Remark: remark, Telegram: 'Not sent', Check: check };
  const at = log.getLastRow() + 1;
  log.getRange(at, 1, 1, PSA_COLS.length).setNumberFormat('@').setValues([PSA_COLS.map(c => row[c] || '')]);
  plan.forEach(x => { setBook_(stk, x.s, left.get(lineKey_(x.s))); setBook_(stk, x.d, got.get(lineKey_(x.d))); });
  return t;
}
const psaNum_ = n => { const a = String(Math.round(n * 1000) / 1000).split('.'); a[0] = a[0].replace(/\B(?=(\d{3})+(?!\d))/g, ','); return a.join('.'); };
function psaMark_(rid, vals) {
  const sh = sheet_(SH.PSA, PSA_COLS), last = sh.getLastRow();
  if (last < 2) return;
  const ids = sh.getRange(1, PSA_COLS.indexOf('Request ID') + 1, last, 1).getDisplayValues();
  for (let i = last - 1; i > 0; i--) if (ids[i][0] === rid) {
    Object.keys(vals).forEach(k => sh.getRange(i + 1, PSA_COLS.indexOf(k) + 1).setValue(vals[k] || ''));
    return;
  }
}
// "Total: 9,800 KG" when there are several items in one unit.
const psaTotal_ = items => {
  const p = items.split('\n').map(x => x.match(/: ([\d,.]+) (\S+)$/));
  if (p.length < 2 || !p.every(m => m && m[2].toUpperCase() === p[0][2].toUpperCase())) return '';
  return '\nTotal: ' + psaNum_(p.reduce((a, m) => a + Number(m[1].replace(/,/g, '')), 0)) + ' ' + p[0][2];
};
const psaText_ = t => '🔁 <b>Transfer to PSA</b>\n' + invEsc_(t.from) + ' → ' + invEsc_(t.to) + '\n\n'
  + t.items.split('\n').map(x => '• ' + invEsc_(x)).join('\n')
  + invEsc_(psaTotal_(t.items)) + '\n\nSent by: ' + invEsc_(t.by) + '\nReceived by: ' + invEsc_(t.receiver) + '\n' + invDm_(t.date) + ' ' + t.time
  + (t.remark ? '\n📝 ' + invEsc_(t.remark) : '') + '\n' + invEsc_(t.id);
const psaToken_ = () => prop_('PSA_TG_TOKEN') || prop_('TELEGRAM_BOT_TOKEN');

// ---------------------------------------------------------------- Transfers to PSA: the day's list and the midnight summary
// Kim, 2 Jan 2027: a table of the day's PSA transfers goes to the group a few minutes after midnight, with a link that opens
// the same list in the app. Nothing is sent for a day without transfers. Reversed transfers are left out.
const PSA_APP = 'https://isteel-app.pages.dev/stock-count/?psa=';
function psaDay_(date) {
  const rows = ledFind_('Date', date).filter(r => r.Type === 'TRANSFER OUT' && /^PSA · /.test(r.Remark) && !ledFind_('Reverses', r['Txn ID']).length);
  const log = rows.length ? objs_(SH.PSA, PSA_COLS) : [];
  return rows.map(r => {
    const tr = r['Transfer ID'], t = log.find(l => l['Transfer ID'] && (tr === l['Transfer ID'] || tr.indexOf(l['Transfer ID'] + '-') === 0)) || {};
    return { id: t['Transfer ID'] || tr, time: r.Time, from: r.Bin, to: r['Other Bin'], material: r.Material, desc: r.Description, batch: r.Batch,
      qty: num_(r.Out), uom: r.UoM, receiver: t.Receiver || '', by: r.User, remark: t.Remark || '' };
  }).sort((a, b) => (a.time + a.id).localeCompare(b.time + b.id));
}
const psaDate_ = v => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : fmt_(new Date(), 'yyyy-MM-dd'));
function psaList_(user, p) {
  counter_(user);
  const date = psaDate_(p.date);
  return { date: date, rows: psaDay_(date) };
}
// The photos of one transfer, for the app (the files in Drive are private, so they are read here).
function psaPhotos_(user, p) {
  counter_(user);
  const id = clip_(p.id, 60), t = objs_(SH.PSA, PSA_COLS).find(r => r['Transfer ID'] === id);
  if (!t) fail_('BAD', 'Transfer not found.');
  const read = url => { const m = String(url).match(/\/d\/([\w-]+)/); if (!m) return '';
    try { const b = DriveApp.getFileById(m[1]).getBlob(); return 'data:' + b.getContentType() + ';base64,' + Utilities.base64Encode(b.getBytes()); } catch (e) { return ''; } };
  return { photos: String(t.Photos || '').split('\n').slice(0, 4).map(read).filter(Boolean), signature: read(t.Signature) };
}
// "1,263 KG + 12 PC": quantities are only added within one unit.
const psaSums_ = rows => {
  const m = {};
  rows.forEach(r => { m[r.uom] = (m[r.uom] || 0) + r.qty; });
  return Object.keys(m).map(u => psaNum_(m[u]) + ' ' + u).join(' + ');
};
const psaDayName_ = date => { const d = new Date(date + 'T12:00:00+07:00'); return fmt_(d, 'EEE') + ' ' + fmt_(d, 'dd-MM-yyyy'); };
// The table as a picture (Telegram has no tables). Any trouble drawing it = '' and the list is sent as text.
function psaPicture_(rows, date) {
  try {
    const S = Charts.ColumnType.STRING, data = Charts.newDataTable();
    ['Date', 'Time', 'Material', 'Batch', 'From', 'To', 'Qty', 'Unit', 'Received'].forEach(h => data.addColumn(S, h));
    const day = fmt_(new Date(date + 'T12:00:00+07:00'), 'dd-MM-yyyy');
    rows.forEach(r => data.addRow([day, r.time, r.desc || r.material, r.batch, r.from, r.to, psaNum_(r.qty), r.uom, r.receiver]));
    return Charts.newTableChart().setDataTable(data.build()).setDimensions(1100, Math.min(2400, 60 + 30 * rows.length)).build().getAs('image/png');
  } catch (e) { console.warn('psa picture: ' + e); return ''; }
}
function psaDailySend_(date) {
  const rows = psaDay_(date);
  if (!rows.length) return 'No PSA transfers on ' + date + '.';
  const token = psaToken_();
  let chat = prop_('PSA_TG_CHAT');
  if (!token || !chat) return 'The Telegram group is not connected.';
  const n = new Set(rows.map(r => r.id)).size;
  const head = '📋 <b>Daily PSA summary</b>, ' + psaDayName_(date) + '\n' + n + ' transfer' + (n > 1 ? 's' : '') + ', ' + invEsc_(psaSums_(rows));
  const link = '\n\n<a href="' + PSA_APP + date + '">View in the app</a>';
  const picture = psaPicture_(rows, date);
  const text = head + '\n' + rows.slice(0, 40).map(r => '\n' + r.time + ' · ' + invEsc_(r.desc || r.material) + ', ' + invEsc_(r.batch) + '\n' + invEsc_(r.from + ' → ' + r.to) + ' · <b>' + invEsc_(psaNum_(r.qty) + ' ' + r.uom) + '</b> · ' + invEsc_(r.receiver)).join('')
    + (rows.length > 40 ? '\n… ' + (rows.length - 40) + ' more in the app' : '');
  const send = () => (picture ? psaApi_(token, 'sendPhoto', { chat_id: chat, photo: picture.setName('psa-' + date + '.png'), caption: head + link, parse_mode: 'HTML' })
    : psaApi_(token, 'sendMessage', { chat_id: chat, text: text.slice(0, 3900) + link, parse_mode: 'HTML' }));
  let r = send();
  if (!r.ok && r.parameters && r.parameters.migrate_to_chat_id) {
    chat = String(r.parameters.migrate_to_chat_id);
    PropertiesService.getScriptProperties().setProperty('PSA_TG_CHAT', chat);
    r = send();
  }
  return r.ok ? '' : r.description || 'Telegram refused the message.';
}
// ---------------------------------------------------------------- Transfers to PSA: the daily A4 report (Kim, 2 Jan 2027)
// After midnight the day's transfers become an A4 PDF with signature boxes: saved in Drive "PSA Transfer Report/yyyy/yyyy-MM",
// posted to the Telegram group and emailed to the addresses set in the app (Transfers to PSA > Emails), so nobody has to click.
// A Power Automate rule on the work mailbox saves the attached PDF into OneDrive.
const PSA_MAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;
const PSA_LOGO = 'https://isteel-app.pages.dev/icons/isi-steel-logo.png';
const psaMails_ = () => String(prop_('PSA_REPORT_EMAILS') || '').split(',').filter(x => PSA_MAIL.test(x));
const psaMailAdmin_ = user => { if (!counter_(user).admin) fail_('AUTH', 'Only admins can change this.', 'មានតែអ្នកគ្រប់គ្រងទេ ដែលអាចកែបាន។'); };
function psaMail_(user) { psaMailAdmin_(user); return { emails: psaMails_() }; }
function psaMailSave_(user, p) {
  psaMailAdmin_(user);
  const list = Array.from(new Set((Array.isArray(p.emails) ? p.emails : []).map(x => String(x).trim().toLowerCase()).filter(Boolean)));
  const bad = list.filter(x => !PSA_MAIL.test(x));
  if (bad.length) fail_('BAD', 'Not an email: ' + bad.join(', '), 'អ៊ីមែលមិនត្រឹមត្រូវ៖ ' + bad.join(', '));
  if (list.length > 20) fail_('BAD', 'Too many emails (max 20).', 'ច្រើនពេក (អតិបរមា ២០)។');
  PropertiesService.getScriptProperties().setProperty('PSA_REPORT_EMAILS', list.join(','));
  return { emails: list };
}
// The report is laid out in a temporary Google Sheet and exported as PDF (Khmer names come out right that way).
function psaReportPdf_(date, rows) {
  const day = fmt_(new Date(date + 'T12:00:00+07:00'), 'dd-MMM-yyyy'), NAVY = '#011e41';
  const head = ['No', 'Time', 'Transfer No', 'Material', 'Batch', 'From', 'To', 'Qty', 'UoM', 'Received by', 'Sent by'];
  const widths = [30, 45, 150, 215, 100, 110, 75, 60, 38, 107, 110], n = head.length;
  const lines = rows.map((r, i) => [String(i + 1), r.time, r.id, r.desc || r.material, r.batch, r.from, r.to, psaNum_(r.qty), r.uom, r.receiver, r.by].map(String));
  const sums = {};
  rows.forEach(r => { sums[r.uom] = (sums[r.uom] || 0) + r.qty; });
  const totals = Object.keys(sums).map(u => ['', '', '', 'Total ' + u, '', '', '', psaNum_(sums[u]), u, '', '']);
  const to = Array.from(new Set(rows.map(r => r.to))).join(', ');
  const ss = SpreadsheetApp.create('PSA report temp ' + date);
  try {
    const sh = ss.getSheets()[0], first = 5, sumAt = first + lines.length, signAt = sumAt + totals.length + 1, last = signAt + 1;
    if (sh.getMaxRows() < last) sh.insertRowsAfter(sh.getMaxRows(), last - sh.getMaxRows());
    else if (sh.getMaxRows() > last) sh.deleteRows(last + 1, sh.getMaxRows() - last);
    sh.deleteColumns(n + 1, sh.getMaxColumns() - n);
    widths.forEach((w, i) => sh.setColumnWidth(i + 1, w));
    sh.getRange(1, 1, last, n).setNumberFormat('@').setFontFamily('Noto Sans Khmer').setFontSize(9).setFontColor('#14213d').setVerticalAlignment('middle');
    sh.getRange(1, 1, 1, 9).merge().setValue('DAILY TRANSFERS TO PSA REPORT').setFontSize(16).setFontWeight('bold').setFontColor(NAVY);
    sh.getRange(2, 1, 1, 9).merge().setValue('Date: ' + day + '   |   To: ' + to + '   |   Transfers: ' + new Set(rows.map(r => r.id)).size).setFontSize(10);
    sh.getRange(2, 1, 1, n).setBorder(null, null, true, null, null, null, NAVY, SpreadsheetApp.BorderStyle.SOLID_THICK);
    sh.getRange(4, 1, 1, n).setValues([head]).setBackground(NAVY).setFontColor('#ffffff').setFontWeight('bold');
    sh.getRange(first, 1, lines.length, n).setValues(lines).setWrap(true)
      .setBorder(null, null, true, null, null, true, '#e5e9ef', SpreadsheetApp.BorderStyle.SOLID);
    sh.getRange(sumAt, 1, totals.length, n).setValues(totals).setBackground('#e8f1fb').setFontWeight('bold');
    sh.getRange(sumAt, 1, 1, n).setBorder(true, null, null, null, null, null, NAVY, SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
    sh.getRange(4, 8, sumAt + totals.length - 4, 1).setHorizontalAlignment('right');
    // Each signature box is one cell, so a page break never cuts it in half.
    [['Prepared by', 1, 4], ['Checked by', 5, 2], ['Approved by', 7, 5]].forEach(([who, col, span]) => {
      const text = who + '\n\n\n\n______________________________\nName:\nDate:';
      sh.getRange(signAt, col, 1, span).merge().setWrap(true).setVerticalAlignment('top').setRichTextValue(SpreadsheetApp.newRichTextValue().setText(text)
        .setTextStyle(0, who.length, SpreadsheetApp.newTextStyle().setBold(true).setFontSize(10).build()).build());
    });
    sh.getRange(last, 1, 1, 4).merge().setValue('Source: Stock Count, Transfers to PSA').setFontSize(8).setFontColor('#6b7280');
    sh.getRange(last, 7, 1, 5).merge().setValue('Created automatically: ' + fmt_(new Date(), 'dd-MMM-yyyy HH:mm')).setFontSize(8).setFontColor('#6b7280').setHorizontalAlignment('right');
    [34, 24, 8, 26].forEach((h, i) => sh.setRowHeight(i + 1, h));
    lines.forEach((x, i) => sh.setRowHeight(first + i, 32));
    totals.forEach((x, i) => sh.setRowHeight(sumAt + i, 26));
    sh.setRowHeight(signAt - 1, 30);
    sh.setRowHeight(signAt, 140);
    sh.setFrozenRows(4);   // the title and the table header on every page
    try { sh.insertImage(UrlFetchApp.fetch(PSA_LOGO).getBlob(), 10, 1, 99, 4).setWidth(118).setHeight(45); }
    catch (e) { sh.getRange(1, 10, 1, 2).merge().setValue('ISI STEEL').setFontSize(16).setFontWeight('bold').setFontColor(NAVY).setHorizontalAlignment('right'); }
    SpreadsheetApp.flush();
    const res = UrlFetchApp.fetch('https://docs.google.com/spreadsheets/d/' + ss.getId() + '/export?format=pdf&gid=' + sh.getSheetId()
      + '&size=A4&portrait=false&fitw=true&gridlines=false&printtitle=false&sheetnames=false&pagenum=CENTER&fzr=true'
      + '&top_margin=0.4&bottom_margin=0.4&left_margin=0.4&right_margin=0.4',
      { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw new Error('Google could not make the PDF (' + res.getResponseCode() + ').');
    return res.getBlob().setName('PSA Transfers ' + date + '.pdf');
  } finally { try { DriveApp.getFileById(ss.getId()).setTrashed(true); } catch (e) { /* gone */ } }
}
function psaPdfSave_(date, pdf) {
  const child = (p, name) => { const it = p.getFoldersByName(name); return it.hasNext() ? it.next() : p.createFolder(name); };
  let root = null;
  const id = prop_('PSA_PDF_FOLDER_ID');
  if (id) { try { root = DriveApp.getFolderById(id); if (root.isTrashed()) root = null; } catch (e) { root = null; } }
  if (!root) { root = DriveApp.createFolder('PSA Transfer Report'); PropertiesService.getScriptProperties().setProperty('PSA_PDF_FOLDER_ID', root.getId()); }
  const folder = child(child(root, date.slice(0, 4)), date.slice(0, 7)), old = folder.getFilesByName(pdf.getName());
  while (old.hasNext()) old.next().setTrashed(true);
  return folder.createFile(pdf).getUrl();
}
// The email around the PDF (Kim, 2 Jan 2027: professional, the link behind words, no long address on show).
function psaMailBody_(date, rows, logo) {
  const day = fmt_(new Date(date + 'T12:00:00+07:00'), 'dd-MMM-yyyy'), count = new Set(rows.map(r => r.id)).size, total = psaSums_(rows);
  const to = Array.from(new Set(rows.map(r => r.to))).join(', ');
  const esc = v => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const facts = [['Date', day], ['Transfers', count], ['Total quantity', total], ['Destination', to]];
  const cell = 'padding:8px 12px;border:1px solid #dde3ea;font-size:14px;';
  const html = '<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6;color:#14213d;max-width:600px">'
    + '<div style="border-bottom:3px solid #011e41;padding-bottom:10px;margin-bottom:16px">' + (logo ? '<img src="cid:logo" alt="ISI STEEL" width="118" height="45" style="display:block;margin-bottom:8px">' : '')
    + '<div style="font-size:18px;font-weight:bold;color:#011e41">Daily Transfers to PSA Report</div></div>'
    + '<p style="margin:0 0 12px">Dear Colleagues,</p>'
    + '<p style="margin:0 0 12px">Please find attached the Daily Transfers to PSA Report for <b>' + esc(day) + '</b>, for your checking and signature.</p>'
    + '<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 18px;min-width:320px">'
    + facts.map(f => '<tr><td bgcolor="#f2f5f9" style="' + cell + 'background:#f2f5f9;font-weight:bold">' + f[0] + '</td><td style="' + cell + '">' + esc(f[1]) + '</td></tr>').join('') + '</table>'
    + '<table cellpadding="0" cellspacing="0" style="margin:0 0 18px"><tr><td bgcolor="#011e41" style="background:#011e41;border-radius:6px;padding:10px 20px">'
    + '<a href="' + PSA_APP + date + '" style="color:#ffffff;text-decoration:none;font-weight:bold">View in the app</a></td></tr></table>'
    + '<p style="margin:0 0 16px">Best regards,<br>ISI STEEL Warehouse &amp; Logistics</p>'
    + '<p style="margin:0;font-size:12px;color:#6b7280">This email is sent automatically by iSteel Stock Count.</p></div>';
  return { subject: 'PSA Transfers Report, ' + day,
    body: ['Dear Colleagues,', '', 'Please find attached the Daily Transfers to PSA Report for ' + day + ', for your checking and signature.', ''].concat(facts.map(f => f[0] + ': ' + f[1]))
      .concat(['', 'Best regards,', 'ISI STEEL Warehouse & Logistics']).join('\n'),
    htmlBody: html };
}
// Drive, Telegram and email one after the other; one that fails never stops the others. Returns '' or what went wrong.
function psaDailyReport_(date) {
  const rows = psaDay_(date);
  if (!rows.length) return '';
  let pdf;
  try { pdf = psaReportPdf_(date, rows); } catch (e) { return 'PDF: ' + e.message; }
  const why = [], step = (name, fn) => { try { fn(); } catch (e) { why.push(name + ': ' + e.message); } };
  step('Drive', () => psaPdfSave_(date, pdf));
  step('Telegram', () => {
    const token = psaToken_(), chat = prop_('PSA_TG_CHAT');
    if (!token || !chat) return;
    const r = psaApi_(token, 'sendDocument', { chat_id: chat, document: pdf, caption: '📄 Daily PSA report, ' + psaDayName_(date) + '. Print and sign.' });
    if (!r.ok) throw new Error(r.description || 'refused');
  });
  step('Email', () => {
    const to = psaMails_();
    if (!to.length) return;
    let logo = null;
    try { logo = UrlFetchApp.fetch(PSA_LOGO).getBlob().setName('isi-steel.png'); } catch (e) { logo = null; }
    const mail = psaMailBody_(date, rows, !!logo);
    MailApp.sendEmail(Object.assign({ to: to.join(','), name: 'iSteel Stock Count', attachments: [pdf] }, mail, logo ? { inlineImages: { logo: logo } } : {}));
  });
  return why.join('; ');
}
/** The timer runs this a few minutes after midnight: it sends the day that just ended, once. */
function psaDailyTick() {
  const date = fmt_(new Date(Date.now() - 12 * 3600e3), 'yyyy-MM-dd');
  const once = (key, send) => {
    if (prop_(key) === date) return;
    const why = send(date);
    if (why) console.log(key + ' ' + date + ': ' + why);
    else PropertiesService.getScriptProperties().setProperty(key, date);
  };
  once('PSA_DAILY_SENT', psaDailySend_);
  once('PSA_REPORT_SENT', psaDailyReport_);
}
/** Run from the editor to get today's summary and PDF report now (the midnight ones are still sent). */
function psaDailyTest() {
  psaDailyTrigger_();
  const date = fmt_(new Date(), 'yyyy-MM-dd');
  console.log('Summary: ' + (psaDailySend_(date) || 'Sent.'));
  console.log('PDF report: ' + (psaDailyReport_(date) || 'Done. Emails: ' + (psaMails_().length || 'none yet')));
}
function psaDailyTrigger_() {
  if (prop_('PSA_DAILY_TRIG') || !prop_('PSA_TG_CHAT')) return;
  try {
    if (!ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'psaDailyTick')) ScriptApp.newTrigger('psaDailyTick').timeBased().atHour(0).nearMinute(15).everyDays(1).create();
    PropertiesService.getScriptProperties().setProperty('PSA_DAILY_TRIG', '1');
  } catch (e) { console.warn('PSA daily trigger: ' + e); }
}
const psaApi_ = (token, method, payload) => JSON.parse(UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/' + method,
  { method: 'post', payload: payload || {}, muteHttpExceptions: true }).getContentText() || '{}');
// Photos + signature as one album, the summary as its caption (a caption holds 1,024 characters; a longer text goes on its own).
// Returns '' when sent, else the reason.
function psaTg_(text, images) {
  const token = psaToken_();
  let chat = prop_('PSA_TG_CHAT');
  if (!token || !chat) return 'The Telegram group is not connected.';
  const long = text.length > 1000;
  const send = () => {
    const blob = (d, i) => { const m = String(d).match(/^data:image\/(jpeg|png);base64,(.+)$/); return Utilities.newBlob(Utilities.base64Decode(m[2]), 'image/' + m[1], 'f' + i + (m[1] === 'png' ? '.png' : '.jpg')); };
    const caption = long ? text.split('\n').slice(0, 2).join('\n') : text;
    if (images.length === 1) return psaApi_(token, 'sendPhoto', { chat_id: chat, photo: blob(images[0], 0), caption: caption, parse_mode: 'HTML' });   // an album needs 2 or more
    const payload = { chat_id: chat }, media = images.map((d, i) => {
      payload['f' + i] = blob(d, i);
      return Object.assign({ type: 'photo', media: 'attach://f' + i }, i ? {} : { caption: caption, parse_mode: 'HTML' });
    });
    payload.media = JSON.stringify(media);
    return psaApi_(token, 'sendMediaGroup', payload);
  };
  try {
    let r = send();
    if (!r.ok && r.parameters && r.parameters.migrate_to_chat_id) {   // the group became a supergroup and got a new id
      chat = String(r.parameters.migrate_to_chat_id);
      PropertiesService.getScriptProperties().setProperty('PSA_TG_CHAT', chat);
      r = send();
    }
    if (!r.ok) return r.description || 'Telegram refused the message.';
    if (long) psaApi_(token, 'sendMessage', { chat_id: chat, text: text.slice(0, 4000), parse_mode: 'HTML' });
    return '';
  } catch (e) { console.log('psa telegram: ' + e.message); return 'Telegram could not be reached.'; }
}
/** Run once from the editor (Kim, 30 Dec 2026): send /start@<the bot> in the group "ISI Bin to PSA", then run this.
 *  Uses Script property TELEGRAM_BOT_TOKEN (or PSA_TG_TOKEN for another bot). Saves PSA_TG_CHAT and says hello in the group. */
function psaTelegramConnect() {
  const token = psaToken_();
  if (!token) throw new Error('Add TELEGRAM_BOT_TOKEN in Project Settings > Script properties first (the token of the bot that is in ISI Bin to PSA).');
  const me = psaApi_(token, 'getMe');
  if (!me.ok) throw new Error('The bot token is not right: ' + (me.description || ''));
  const bot = me.result.first_name + ' (@' + me.result.username + ')';
  const up = psaApi_(token, 'getUpdates', { limit: '100' });
  if (!up.ok) throw new Error(/webhook/i.test(up.description || '') ? 'Bot ' + bot + ' has a webhook, so it cannot list groups. Put the group id in Script property PSA_TG_CHAT by hand.' : (up.description || 'getUpdates failed'));
  let chat = null;
  (up.result || []).forEach(u => { const m = u.message || u.my_chat_member || u.edited_message; const c = m && m.chat;
    if (c && /PSA/i.test(c.title || '')) chat = c; });   // the newest PSA group wins
  if (!chat) throw new Error('The bot ' + bot + ' sees no PSA group. Send /start@' + me.result.username + ' in ISI Bin to PSA, then run psaTelegramConnect again.');
  PropertiesService.getScriptProperties().setProperty('PSA_TG_CHAT', String(chat.id));
  const hi = psaApi_(token, 'sendMessage', { chat_id: String(chat.id), text: '✅ Connected. Transfers to PSA will be posted here with photos and the receiver signature.' });
  if (!hi.ok) throw new Error('Found the group but cannot post in it: ' + (hi.description || ''));
  scBump_();
  const msg = 'Connected to "' + chat.title + '" with bot ' + bot + '.';
  console.log(msg);
  return msg;
}

// Stock card of one line: its balance and its movements, newest first (last 200).
function card_(user, p) {
  counter_(user);
  const b = activeBin_(p.bin);
  const s = findLine_(stock_(b.bin), b.bin, p);
  if (!s) fail_('NOLINE', 'This material and batch is not in this bin.');
  const rows = objs_(SH.LED, LED_COLS).filter(r => ledSame_(r, s));
  return { line: s, rows: rows.slice(-200).reverse().map(ledRow_), counts: lineCounts_(b.bin, s) };
}
// Kim, 27 Dec 2026: the stock card also shows every count of the line (Counts tab), newest first.
function lineCounts_(bin, s) {
  const norm = v => String(v == null ? '' : v).trim().toUpperCase().replace(/^0+(?=\d)/, ''), at = String(bin).toUpperCase();
  return objsTail_(SH.CNT, CNT_COLS, 20000).filter(r => r.Type === 'Count' && String(r['Actual Bin'] || r.Bin).toUpperCase() === at
    && norm(r.SKU || r.Material) === norm(s.material) && norm(r['Batch No'] || r.Batch) === norm(s.batch)).slice(-50).reverse().map(r => {
    const uom = r['OH UoM'] || s.uom, one = r['Counted Qty'] || '', [bd, kg, pc] = boxes_(one, uom, r['Counted Qty Bundle'], r['Counted Qty Kg'], r['Counted Qty Pcs']);
    const qty = /^KG$/i.test(uom) ? (kg === '' || kg == null ? '' : num_(kg)) : (bd || pc ? num_(bd) * (s.pcsPerBundle || 1) + num_(pc) : '');
    const text = one !== '' ? one + ' ' + uom : [bd && bd + ' bd', kg && kg + ' kg', pc && pc + ' pcs'].filter(Boolean).join(' ');
    return { date: r.Date, time: r.Time, by: r['Counted By'] || '', qty: qty, text: text, book: r['On Hand'] === '' ? '' : num_(r['On Hand']), uom: uom };
  });
}

// Kim, 27 Dec 2026: the Count report lets the user pick any counted day. Returns every counted day and the rows of the
// asked days (none asked: the newest day; all: every day). A line counted again the same day keeps only the latest count.
// Row: [date, time, counter, bin, material, desc, batch, sloc, uom, on hand, bundles, kg, pcs]
function countHist_(user, p) {
  const see = seeFn_(counter_(user));
  const all = objs_(SH.CNT, CNT_COLS).filter(r => r.Type === 'Count' && r.Date);
  const dates = [...new Set(all.map(r => r.Date))].sort().reverse();
  const want = {};
  (p.all ? dates : (Array.isArray(p.dates) && p.dates.length ? p.dates : dates.slice(0, 1))).forEach(d => { want[d] = 1; });
  const last = {};
  all.forEach(r => {
    if (!want[r.Date]) return;
    const bin = r['Actual Bin'] || r.Bin || '', mat = r.SKU || r.Material || '', batch = r['Batch No'] || r.Batch || '';
    if (see && !see(mat, bin, r.Sloc)) return;
    last[[r.Date, bin, mat, batch].join('|').toUpperCase()] = [r.Date, r.Time, r['Counted By'], bin, mat, r.Description, batch, r.Sloc, r['OH UoM'],
      r['On Hand']].concat(boxes_(r['Counted Qty'], r['OH UoM'], r['Counted Qty Bundle'], r['Counted Qty Kg'], r['Counted Qty Pcs']));
  });
  return { dates: dates, got: Object.keys(want), rows: Object.keys(last).map(k => last[k]) };
}

// History of every line in one bin in one call (Kim, 28 Nov: "history takes much time"). The phone asks for it as soon as
// the bin opens and keeps it, so a stock card shows its history at once and only refreshes in the background.
function binCards_(user, p) {
  const see = seeFn_(counter_(user));
  const b = activeBin_(p.bin), key = String(b.bin).toUpperCase();
  const rows = objs_(SH.LED, LED_COLS).filter(r => String(r.Bin).toUpperCase() === key && (!see || see(r.Material, r.Bin, r.SLOC)));
  return { bin: b.bin, rows: rows.slice(-400).reverse().map(ledRow_) };
}

// Admin fix of one stock line (Kim, 19 Nov, option 2): change batch / SLOC / balance, or delete the line.
// A balance change is an ADJUST row in the Stock Ledger (old rows are never changed); a reason is required.
// Delete first adjusts the balance to 0, then removes the Stock On Hand row.
function editLine_(user, p) {
  const who = counter_(user);
  if (!who.admin) fail_('ADMIN', 'Only an admin can edit or delete a stock line.', 'មានតែអ្នកគ្រប់គ្រងទេ ដែលអាចកែ ឬលុបបាន។');
  const dup = posted_(p.requestId);
  if (dup) return dup;
  const reason = clip_(p.reason, 200);
  if (!reason) fail_('BAD', 'Enter the reason.', 'សូមបញ្ចូលមូលហេតុ។');
  const b = activeBin_(p.bin);
  const s = findLine_(stock_(b.bin), b.bin, p);
  if (!s) fail_('NOLINE', 'This material and batch is not in this bin.', 'សម្ភារៈ និងបាច់នេះមិនមានក្នុងទីតាំងនេះទេ។');
  const del = p.delete === true || p.delete === 'true';
  const bal = del ? 0 : Number(p.balance);
  if (!isFinite(bal) || bal < 0) fail_('BAD', 'Balance must be 0 or more.', 'សមតុល្យត្រូវ 0 ឬច្រើនជាងនេះ។');
  if (!/^(kg|kgs|ton|t)$/i.test(String(s.uom || '').trim()) && Math.floor(bal) !== bal) fail_('BAD', 'Balance must be a whole number.', 'សមតុល្យត្រូវជាលេខគត់។');
  const n = del ? s : Object.assign({}, s, { batch: p.newBatch == null ? s.batch : clip_(p.newBatch, 40), sloc: p.newSloc == null ? s.sloc : clip_(p.newSloc, 20) });
  const moved = lineKey_(n) !== lineKey_(s);
  if (moved && findLine_(stock_(b.bin), b.bin, n)) fail_('BAD', 'This bin already has a line with that batch and SLOC.', 'ទីតាំងនេះមានបាច់ និង SLOC នេះរួចហើយ។');
  const diff = Math.round((bal - s.book) * 1000) / 1000;
  if (!diff && !moved && !del) fail_('BAD', 'Nothing changed.', 'មិនមានការផ្លាស់ប្តូរទេ។');
  const sh = sheet_(SH.STK, STK_COLS), last = sh.getLastRow();
  const v = last < 2 ? [] : sh.getRange(2, 1, last - 1, 5).getDisplayValues();
  const row = v.findIndex(r => lineKey_({ bin: r[0], material: r[1], batch: r[3], sloc: r[4] }) === lineKey_(s)) + 2;
  if (row < 2) fail_('NOLINE', 'This line is not in Stock On Hand.');
  const now = new Date(), id = txnId_('ADJ', now);
  const note = [del ? 'Deleted line' : '', moved ? 'Batch/SLOC ' + s.batch + ' / ' + s.sloc + ' -> ' + n.batch + ' / ' + n.sloc : '', reason].filter(Boolean).join(' · ');
  ledgerAppend_([ledgerRow_(id, now, 'ADJUST', b.bin, n, 0, bal, { In: diff > 0 ? diff : '', Out: diff < 0 ? -diff : '', Remark: note, User: name_(who, user), 'Request ID': clip_(p.requestId, 80) })]);
  if (del) sh.deleteRow(row);
  else {
    if (moved) sh.getRange(row, 4, 1, 2).setValues([[n.batch, n.sloc]]);
    if (diff) sh.getRange(row, 8).setValue(bal);
  }
  return { id: id, balance: bal, deleted: del, batch: n.batch, sloc: n.sloc };
}

// ---------------------------------------------------------------- fix a wrong movement (Kim, 27 Nov, question 2)
// Reverse = a REVERSAL row that cancels the movement (both legs of a transfer); the old row is never changed or deleted.
// Users fix only their own movements of today; admins and supervisors any. Undo within 5 minutes needs no reason.
// Fix an app line from Movements › MB51 pop-up (Kim, 7 Dec): reverse the old IN/OUT (kept, with reason) and post the corrected one
// (same bin / material / batch / posting date) in one go. Qty 0 = reverse only.
function fixMove_(user, p) {
  const who = counter_(user), reason = clip_(p.reason, 200);
  if (!reason) fail_('BAD', 'Enter the reason.', 'សូមបញ្ចូលមូលហេតុ។');
  // GI confirmed (Kim, 7 Dec): locked for everyone except admins.
  const gk = clip_(p.giKey, 160).toUpperCase();
  if (gk && !who.admin && objs_(SH.GI, GI_COLS).some(r => String(r.Key).toUpperCase() === gk && String(r['MB51 File'] || '').indexOf('CORRECTION | ') !== 0))
    fail_('DENIED', 'GI is confirmed. Only an admin can edit this line.', 'GI បានបញ្ជាក់រួច។ មានតែអ្នកគ្រប់គ្រងទេដែលអាចកែ។');
  const qty = Number(p.qty);
  if (!(qty >= 0)) fail_('BAD', 'Quantity is not a number.', 'ចំនួនមិនត្រឹមត្រូវ។');
  const today = fmt_(new Date(), 'yyyy-MM-dd'), post = String(p.postDate || '') === today ? '' : String(p.postDate || '');
  if (qty > 0 && post) lateDate_(who, { postDate: post });   // check the date before anything is written
  // Kim, 17 Dec: UoM can be corrected. The line must be empty once the old movement is reversed (checked before anything is written).
  const uom = clip_(p.uom, 10).toUpperCase(); let uFix = null;
  if (qty > 0) {
    const s0 = findLine_(stock_(p.bin), p.bin, p);
    const o = s0 ? ledFind_('Txn ID', clip_(p.id, 60))[0] || {} : {}, same = s0 && o.Bin && ledSame_(o, s0);
    const after = s0 ? Math.round((Number(s0.book) - (same ? num_(o.In) - num_(o.Out) : 0)) * 1000) / 1000 : 0;
    // Type changed to OUT: the stock must be there once the old movement is reversed.
    if (String(p.type).toUpperCase() === 'OUT' && after < qty) fail_('BAD', 'Not enough stock for this OUT (' + after + ' left after the fix).', 'ស្តុកមិនគ្រប់សម្រាប់ចេញ (នៅសល់ ' + after + ' ក្រោយកែ)។');
    if (s0 && uom && String(s0.uom).toUpperCase() !== uom) {
      if (after) fail_('BAD', 'This line still has ' + after + ' ' + s0.uom + ' in stock, so its UoM cannot change.', 'បន្ទាត់នេះនៅមានស្តុក ' + after + ' ' + s0.uom + ' មិនអាចប្តូរឯកតាបានទេ។');
      uFix = s0;
    }
  }
  const rv = reverse_(user, { requestId: String(p.requestId || '') + '-r', id: p.id, reason: '✎ ' + reason });
  if (!(qty > 0)) return { reversed: rv };
  if (uFix) setUom_(sheet_(SH.STK, STK_COLS), uFix, uom);
  const mv = move_(user, { requestId: String(p.requestId || '') + '-m', type: p.type, bin: p.bin, material: p.material, batch: p.batch, sloc: p.sloc, uom: p.uom, desc: p.desc,
    qty: qty, reference: p.reference, remark: '✎ ' + clip_(p.id, 60) + ' · ' + reason, postDate: post });
  return { reversed: rv, moved: mv };
}
function reverse_(user, p) {
  const who = counter_(user), by = name_(who, user);
  const dup = posted_(p.requestId);
  if (dup) return dup;
  const id = clip_(p.id, 60);
  const all = objs_(SH.LED, LED_COLS);
  let rows = all.filter(r => r['Txn ID'] === id || (r['Transfer ID'] && r['Transfer ID'] === id));
  if (rows.length === 1 && rows[0]['Transfer ID']) rows = all.filter(r => r['Transfer ID'] === rows[0]['Transfer ID']);
  if (!id || !rows.length) fail_('BAD', 'This movement is not in the Stock Ledger.', 'រកមិនឃើញចលនានេះក្នុងបញ្ជីទេ។');
  if (rows.some(r => !/^(IN|OUT|TRANSFER IN|TRANSFER OUT)$/i.test(r.Type))) fail_('BAD', 'Only Stock IN, OUT and Transfer can be reversed. Use Edit on the stock line.', 'អាចកែបានតែ ចូល ចេញ និងផ្ទេរ។ សូមប្រើ កែ លើបន្ទាត់ស្តុក។');
  const ids = rows.map(r => r['Txn ID']);
  if (all.some(r => ids.indexOf(String(r.Reverses || '')) >= 0)) fail_('BAD', 'This movement was already reversed.', 'ចលនានេះបានកែរួចហើយ។');
  const now = new Date(), boss = !!(who.admin || who.supervisor);
  if (!boss && rows[0].User !== by) fail_('NOACCESS', 'You can fix only your own movements. Ask a supervisor.', 'អ្នកអាចកែបានតែចលនារបស់ខ្លួនឯង។ សូមស្នើប្រធានក្រុម។');
  if (!boss && rows[0].Date !== fmt_(now, 'yyyy-MM-dd')) fail_('NOACCESS', 'You can fix only movements of today. Ask a supervisor.', 'អ្នកអាចកែបានតែចលនាថ្ងៃនេះ។ សូមស្នើប្រធានក្រុម។');
  const mins = (fmt_(now, 'HH:mm').split(':').reduce((a, x) => a * 60 + Number(x), 0)) - (String(rows[0].Time).split(':').reduce((a, x) => a * 60 + Number(x), 0));
  const undo = (p.undo === true || p.undo === 'true') && rows[0].Date === fmt_(now, 'yyyy-MM-dd') && mins >= 0 && mins <= 5;
  const reason = clip_(p.reason, 200) || (undo ? 'Undo' : '');
  if (!reason) fail_('BAD', 'Enter the reason.', 'សូមបញ្ចូលមូលហេតុ។');
  // Check every line first (no negative stock), then write all rows in one go.
  const stk = sheet_(SH.STK, STK_COLS), plan = [];
  rows.forEach(r => {
    const s = findLine_(stock_(r.Bin), r.Bin, { material: r.Material, batch: r.Batch, sloc: r.SLOC });
    if (!s) fail_('NOLINE', 'Line ' + r.Material + ' is no longer in bin ' + r.Bin + '.', 'បន្ទាត់ ' + r.Material + ' លែងមានក្នុង ' + r.Bin + '។');
    const delta = Math.round((num_(r.Out) - num_(r.In)) * 1000) / 1000, bal = Math.round((Number(s.book) + delta) * 1000) / 1000;
    if (bal < 0) fail_('BAD', 'Not enough stock in ' + r.Bin + ' to reverse this (it was already moved out).', 'ស្តុកក្នុង ' + r.Bin + ' មិនគ្រប់ដើម្បីកែ (បានចេញរួច)។');
    plan.push({ r: r, s: s, delta: delta, bal: bal });
  });
  const rid = txnId_('REV', now);
  ledgerAppend_(plan.map((x, i) => ledgerRow_(rid + (plan.length > 1 ? '-' + (i + 1) : ''), now, 'REVERSAL', x.r.Bin, x.s, 0, x.bal,
    { In: x.delta > 0 ? x.delta : '', Out: x.delta < 0 ? -x.delta : '', Reference: x.r.Reference, 'Other Bin': x.r['Other Bin'], Remark: '↶ ' + x.r['Txn ID'] + ' · ' + reason,
      User: by, 'Request ID': clip_(p.requestId, 80), Reverses: x.r['Txn ID'] })));
  plan.forEach(x => setBook_(stk, x.s, x.bal));
  return { id: rid, reversed: ids, balances: plan.map(x => ({ bin: x.r.Bin, material: x.s.material, batch: x.s.batch, sloc: x.s.sloc, balance: x.bal })) };
}

// ---------------------------------------------------------------- MB51 compare: Confirm GI (Kim, 27 Nov, points 12-13)
// Ticked compare lines are saved once to GI Reconciliation; the GI Status column reads them back by key (reference|material|batch).
const GI_COLS = ['GI ID', 'Confirmed At', 'Confirmed By', 'MB51 File', 'Key', 'Posting Date', 'Reference', 'Mat. Doc', 'Mvt', 'Material', 'Description',
  'Batch', 'Bin', 'SLoc', 'App Qty', 'MB51 Qty', 'Diff', 'UoM', 'Result', 'Remark'];
function giConfirm_(user, p) {
  const who = counter_(user), by = name_(who, user);
  const lines = Array.isArray(p.lines) ? p.lines.slice(0, 3000) : [];
  if (!lines.length) fail_('BAD', 'Tick at least one line.', 'សូមធីកយ៉ាងហោចណាស់មួយបន្ទាត់។');
  const have = {}; objs_(SH.GI, GI_COLS).forEach(r => { have[String(r.Key).toUpperCase()] = 1; });
  const now = new Date(), at = fmt_(now, 'yyyy-MM-dd HH:mm'), gid = txnId_('GI', now), add = [];
  lines.forEach(l => {
    const key = clip_(l.key, 160).toUpperCase();
    if (!key || have[key]) return;
    have[key] = 1;
    const n = v => (v === '' || v == null ? '' : num_(v));
    add.push({ 'GI ID': gid, 'Confirmed At': at, 'Confirmed By': by, 'MB51 File': clip_(p.file, 120), Key: key, 'Posting Date': clip_(l.post, 20), Reference: clip_(l.ref, 60),
      'Mat. Doc': clip_(l.doc, 40), Mvt: clip_(l.mvt, 10), Material: clip_(l.material, 40), Description: clip_(l.desc, 120), Batch: clip_(l.batch, 40), Bin: clip_(l.bin, 80),
      SLoc: clip_(l.sloc, 20), 'App Qty': n(l.appQty), 'MB51 Qty': n(l.sapQty), Diff: n(l.diff), UoM: clip_(l.uom, 10), Result: clip_(l.result, 30), Remark: clip_(l.remark, 120) });
  });
  if (add.length) {
    const sh = sheet_(SH.GI, GI_COLS);
    const head = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getDisplayValues()[0].map(h => String(h).trim());
    sh.getRange(sh.getLastRow() + 1, 1, add.length, head.length).setValues(add.map(r => head.map(h => (r[h] == null ? '' : r[h]))));
  }
  return { id: gid, added: add.length, skipped: lines.length - add.length, at: at, by: by };
}
// Undo GI confirm / correction (Kim, 17 Dec 2026): deletes the GI Reconciliation rows of these keys. Admin, or who confirmed them.
function giUndo_(user, p) {
  const who = counter_(user), by = String(name_(who, user) || '').trim().toUpperCase();
  const keys = {}; (Array.isArray(p.keys) ? p.keys : []).slice(0, 500).forEach(k => { const v = String(k || '').trim().toUpperCase(); if (v) keys[v] = 1; });
  if (!Object.keys(keys).length) fail_('BAD', 'Nothing to undo.');
  const sh = sheet_(SH.GI, GI_COLS), last = sh.getLastRow();
  if (last < 2) return { removed: 0 };
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(h => String(h).trim().toLowerCase());
  const cK = head.indexOf('key'), cB = head.indexOf('confirmed by');
  if (cK < 0) fail_('BAD', 'GI Reconciliation has no Key column.');
  const vals = sh.getRange(2, 1, last - 1, head.length).getDisplayValues(), del = [];
  vals.forEach((r, i) => {
    if (!keys[String(r[cK]).trim().toUpperCase()]) return;
    if (!who.admin && String(cB >= 0 ? r[cB] : '').trim().toUpperCase() !== by) fail_('DENIED', 'Only an admin or the person who confirmed it can undo.', 'មានតែ Admin ឬអ្នកបញ្ជាក់ទេ ដែលអាចធ្វើអោយដូចដើមបាន។');
    del.push(i + 2);
  });
  del.reverse().forEach(row => sh.deleteRow(row));
  return { removed: del.length };
}
function giList_(user) {
  counter_(user);
  return { rows: objs_(SH.GI, GI_COLS).slice(-20000).map(r => ({ key: r.Key, at: r['Confirmed At'], by: r['Confirmed By'], file: r['MB51 File'] })) };
}

// ---------------------------------------------------------------- Document check (Kim, 7 Dec 2026, mockup B https://claude.ai/artifact/KL1NcfJvmq1wmJ1j8BUzqv)
// Staff scan the barcode of every SAP paper (DN, GR no.) with a USB scanner or the phone camera; the browser compares the scans
// with the Reference of the day's Stock IN / OUT. A number scanned before (any day) is refused unless "keep" (saved with Flag Repeat).
// A "Note" row explains an app movement that has no paper (Number = that reference).
const DOC_COLS = ['Scan ID', 'Date', 'Time', 'Number', 'Scanned By', 'Email', 'Device', 'Flag', 'Note'];
const docNum_ = v => String(v == null ? '' : v).trim().toUpperCase().replace(/\s+/g, '').replace(/^0+(?=\d)/, '');
const docRow_ = r => ({ id: r['Scan ID'], date: String(r.Date), time: String(r.Time), number: String(r.Number), by: r['Scanned By'], email: r.Email, device: r.Device, flag: r.Flag, note: r.Note });
function docScan_(user, p) {
  const who = counter_(user), num = docNum_(p.number).slice(0, 60);
  if (!num || num.length < 4) fail_('BAD', 'Not a document number.', 'មិនមែនជាលេខឯកសារ។');
  const rows = objs_(SH.DOC, DOC_COLS), old = rows.filter(r => r.Flag !== 'Note' && docNum_(r.Number) === num);
  if (old.length && !p.keep) return { repeat: docRow_(old[old.length - 1]) };
  const now = new Date(), r = { 'Scan ID': txnId_('DS', now), Date: fmt_(now, 'yyyy-MM-dd'), Time: fmt_(now, 'HH:mm:ss'), Number: num, 'Scanned By': name_(who, user),
    Email: user.email, Device: clip_(p.device, 20), Flag: old.length ? 'Repeat' : '', Note: clip_(p.note, 200) };
  // A repeat is remarked in the sheet too (Kim, 7 Dec): Note says when / who scanned it first, row in red.
  const first = old[0];
  if (first && !r.Note) r.Note = 'Scanned before: ' + docRow_(first).date + ' ' + String(docRow_(first).time).slice(0, 5) + ' by ' + (first['Scanned By'] || '') + ' (' + (first['Scan ID'] || '') + ')' + (old.length > 1 ? ' · scan no. ' + (old.length + 1) : '');
  const sh = sheet_(SH.DOC, DOC_COLS);
  const head = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getDisplayValues()[0].map(h => String(h).trim());
  const rg = sh.getRange(sh.getLastRow() + 1, 1, 1, head.length);
  rg.setNumberFormat('@').setValues([head.map(h => (r[h] == null ? '' : r[h]))]);
  if (old.length) rg.setBackground('#fde2e2').setFontColor('#b91c1c');
  return { row: docRow_(r), repeatOf: old.length ? docRow_(old[old.length - 1]) : null };
}
function docList_(user) {
  counter_(user);
  return { rows: objs_(SH.DOC, DOC_COLS).slice(-30000).map(docRow_) };
}
// Delete a wrong scan: your own scan of today, or any scan for an admin.
function docDel_(user, p) {
  const who = counter_(user), sh = sheet_(SH.DOC, DOC_COLS), v = sh.getDataRange().getDisplayValues(), head = v[0].map(h => String(h).trim());
  const ci = head.indexOf('Scan ID'), ce = head.indexOf('Email'), cd = head.indexOf('Date'), today = fmt_(new Date(), 'yyyy-MM-dd');
  for (let i = v.length - 1; i >= 1; i--) {
    if (v[i][ci] !== String(p.id || '')) continue;
    if (!who.admin && (String(v[i][ce]).toLowerCase() !== user.email || v[i][cd] !== today)) fail_('DENIED', 'You can delete only your own scans of today.', 'អ្នកអាចលុបតែការស្កេនរបស់អ្នកថ្ងៃនេះប៉ុណ្ណោះ។');
    sh.deleteRow(i + 1);
    return { deleted: p.id };
  }
  fail_('BAD', 'Scan not found.', 'រកមិនឃើញ។');
}
// Compare result per scan, written to the Doc Scans 'Result' column (Kim, 7 Dec): Matched / Paper only / Typo? / Other day / Repeat.
function docMark_(user, p) {
  counter_(user);
  const marks = {}; (Array.isArray(p.marks) ? p.marks : []).forEach(m => { if (m && m.id) marks[String(m.id)] = clip_(m.result, 120); });
  const sh = sheet_(SH.DOC, DOC_COLS), last = sh.getLastRow();
  let head = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getDisplayValues()[0].map(h => String(h).trim());
  let cr = head.indexOf('Result');
  if (cr < 0) { cr = head.length; sh.getRange(1, cr + 1).setValue('Result').setFontWeight('bold').setBackground('#011e41').setFontColor('#ffffff'); }
  if (last < 2) return { marked: 0 };
  const ids = sh.getRange(2, head.indexOf('Scan ID') + 1, last - 1, 1).getDisplayValues(), rg = sh.getRange(2, cr + 1, last - 1, 1), cur = rg.getDisplayValues();
  const bg = rg.getBackgrounds(); let n = 0;
  ids.forEach((r, i) => { const m = marks[r[0]]; if (m == null || cur[i][0] === m) return; cur[i][0] = m; n++;
    bg[i][0] = /^Matched/.test(m) ? '#dcfce7' : /^Repeat/.test(m) ? '#fde2e2' : m ? '#fef3c7' : '#ffffff'; });
  if (n) { rg.setNumberFormat('@').setValues(cur); rg.setBackgrounds(bg); }
  return { marked: n };
}
function docNote_(user, p) {
  const who = counter_(user), num = docNum_(p.number).slice(0, 60), note = clip_(p.note, 200);
  if (!num || !note) fail_('BAD', 'Write the reason.', 'សូមសរសេរមូលហេតុ។');
  const now = new Date(), r = { 'Scan ID': txnId_('DN', now), Date: clip_(p.date, 10) || fmt_(now, 'yyyy-MM-dd'), Time: fmt_(now, 'HH:mm:ss'), Number: num, 'Scanned By': name_(who, user),
    Email: user.email, Device: '', Flag: 'Note', Note: note };
  const sh = sheet_(SH.DOC, DOC_COLS);
  const head = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getDisplayValues()[0].map(h => String(h).trim());
  sh.getRange(sh.getLastRow() + 1, 1, 1, head.length).setNumberFormat('@').setValues([head.map(h => (r[h] == null ? '' : r[h]))]);
  return { row: docRow_(r) };
}

// Writes the latest count into the Stock On Hand row of this line (Kim, 19 Nov): a new count REPLACES the old
// Counted Qty Bundle / Kg / Pcs (no more adding up) and stamps Count Date + Count Time. Every count stays in the
// Counts tab, which is the history. Total Counted Qty Kg = the Kg total, Difference = counted - Book Qty.
// Columns are found by header name; Count Date / Count Time are added at the end of the header if missing.
/** Line key -> sheet row of Stock On Hand, read once per save. */
function stockIndex_(sh) {
  const last = sh.getLastRow(), m = {};
  if (last < 2) return m;
  sh.getRange(2, 1, last - 1, 5).getDisplayValues().forEach((r, i) => { const k = lineKey_({ bin: r[0], material: r[1], batch: r[3], sloc: r[4] }); if (!(k in m)) m[k] = i + 2; });
  return m;
}
function addCounted_(sh, s, l, now, by, ix) {
  const last = sh.getLastRow();
  if (last < 2) return;
  let head = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(h => String(h).trim().toLowerCase());
  ['Count Date', 'Count Time', 'Counted Qty', 'Counted By'].forEach(h => {
    if (head.indexOf(h.toLowerCase()) < 0) { sh.getRange(1, head.length + 1).setValue(h); head.push(h.toLowerCase()); }
  });
  const col = n => head.indexOf(n) + 1;
  const row = (ix || stockIndex_(sh))[lineKey_({ bin: s.bin, material: s.material, batch: s.batch, sloc: s.sloc })];
  if (!row) return;
  const num = x => (x === '' || x == null ? '' : Number(x));
  const vals = { 'counted qty bundle': num(l.bundles), 'counted qty kg': num(l.kg), 'counted qty pcs': num(l.pieces) };
  const tot = { bundles: vals['counted qty bundle'] || 0, kg: vals['counted qty kg'] || 0, pieces: vals['counted qty pcs'] || 0 };
  // Total kg = kg counted + bundles and pieces turned into kg with the Product Master. Difference is in the book unit.
  vals['total counted qty kg'] = countedKg(tot, s.pcsPerBundle, s.kgPerPc);
  const diff = countDiff(tot, s.uom, s.pcsPerBundle, s.kgPerPc, s.book);
  vals.difference = diff;
  const t = now || new Date();
  vals['count date'] = fmt_(t, 'yyyy-MM-dd');
  vals['count time'] = fmt_(t, 'HH:mm');
  // Counted Qty in the book unit (Kim, 20 Nov) = book at the count + difference; Counted By = the counter's name.
  vals['counted qty'] = Math.round((Number(s.book) + Number(diff)) * 1000) / 1000;
  vals['counted by'] = by || '';
  const cols = Object.keys(vals).filter(col).sort((a, b) => col(a) - col(b));
  if (!cols.length) return;
  const first = col(cols[0]);
  if (col(cols[cols.length - 1]) - first === cols.length - 1) sh.getRange(row, first, 1, cols.length).setValues([cols.map(n => vals[n])]);
  else cols.forEach(n => sh.getRange(row, col(n)).setValue(vals[n]));
}

// Writes the new book qty into the Stock On Hand row of this line.
function setUom_(sh, s, uom) {
  const last = sh.getLastRow();
  if (last < 2) return;
  const v = sh.getRange(2, 1, last - 1, 5).getDisplayValues();
  const i = v.findIndex(r => lineKey_({ bin: r[0], material: r[1], batch: r[3], sloc: r[4] }) === lineKey_({ bin: s.bin, material: s.material, batch: s.batch, sloc: s.sloc }));
  if (i >= 0) sh.getRange(i + 2, 6).setValue(uom);
}
function setBook_(sh, s, qty) {
  const last = sh.getLastRow();
  if (last < 2) return;
  const v = sh.getRange(2, 1, last - 1, 5).getDisplayValues();
  const i = v.findIndex(r => lineKey_({ bin: r[0], material: r[1], batch: r[3], sloc: r[4] }) === lineKey_({ bin: s.bin, material: s.material, batch: s.batch, sloc: s.sloc }));
  if (i >= 0) sh.getRange(i + 2, 8).setValue(qty);
}

function savePhoto_(id, dataUrl) {
  const m = String(dataUrl).match(/^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) fail_('BAD', 'Photo must be a JPEG or PNG image.');
  const bytes = Utilities.base64Decode(m[2]);
  if (bytes.length > MAX_PHOTO_BYTES) fail_('BAD', 'Photo is too large. Try again.');
  const blob = Utilities.newBlob(bytes, 'image/' + m[1], id + '.' + (m[1] === 'png' ? 'png' : 'jpg'));
  return DriveApp.getFolderById(prop_('SC_FOLDER_ID')).createFile(blob).getUrl();
}

// Writes the last count date and status into the Bin Master row (book qty lives in Stock On Hand).
function markBin_(bin, when, status) {
  const d = binRows_(), c = binHead_(d.head);
  if (c.code < 0 || c.last < 0 || c.status < 0) return;
  const i = d.rows.findIndex(r => String(r[c.code]).trim().toUpperCase() === bin.toUpperCase());
  if (i < 0) return;
  d.sh.getRange(i + 2, c.last + 1, 1, 1).setValue(when);
  d.sh.getRange(i + 2, c.status + 1, 1, 1).setValue(status);
}

// ---------------------------------------------------------------- Count tasks (Kim, 7 Dec 2026)
// Bin movement summary: an admin / supervisor ticks bins and assigns a stock count to a counter with a date. The counter's app
// rings like a call (it asks taskList every ~40 s). Saving a count of that bin by that person closes the task (Status Done).
const TASK_COLS = ['Task ID', 'Assigned At', 'Assigned By', 'Assigner Email', 'Counter', 'Counter Email', 'Bin', 'Count Date', 'Note', 'Status', 'Seen At', 'Done At'];
const canAssign_ = who => !!who && (who.admin || who.supervisor);
function taskPeople_(user) {
  const who = counter_(user);
  if (!canAssign_(who)) fail_('DENIED', 'Only admins and supervisors can assign counts.', 'មានតែអ្នកគ្រប់គ្រង និងប្រធានក្រុមទេ ដែលអាចចាត់តាំងការរាប់។');
  const sh = SpreadsheetApp.openById(prop_('USERS_SHEET_ID')).getSheetByName('Users');
  if (!sh || sh.getLastRow() < 2) return [];
  const v = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues(), head = v[0].map(h => String(h).trim()), c = n => head.indexOf(n);
  const e = c('Email'), n = c('Name'), a = c('Active'), r = c('Role'), t = c(APP_COL), w = c('Inbound Warehouse');
  if (e < 0) return [];
  return v.slice(1).filter(x => /@/.test(String(x[e])) && (a < 0 || yes_(x[a])) && ((t >= 0 && yes_(x[t])) || (r >= 0 && /admin/i.test(String(x[r])))))
    .map(x => ({ name: n >= 0 ? String(x[n]).trim() : '', email: String(x[e]).trim().toLowerCase(), wh: w >= 0 ? String(x[w] || '').trim() : '', role: r >= 0 ? String(x[r] || '').trim() : '' }))
    .sort((x, y) => x.name.localeCompare(y.name));
}
function taskAssign_(user, p) {
  const who = counter_(user);
  if (!canAssign_(who)) fail_('DENIED', 'Only admins and supervisors can assign counts.', 'មានតែអ្នកគ្រប់គ្រង និងប្រធានក្រុមទេ ដែលអាចចាត់តាំងការរាប់។');
  const email = String(p.email || '').trim().toLowerCase();
  const person = taskPeople_(user).find(x => x.email === email);
  if (!person) fail_('BAD', 'Pick a person who has Stock Count access.', 'សូមជ្រើសអ្នកដែលមានសិទ្ធិរាប់ស្តុក។');
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(p.date || '')) ? String(p.date) : fmt_(new Date(), 'yyyy-MM-dd');
  const bins = Array.from(new Set((Array.isArray(p.bins) ? p.bins : []).map(b => clip_(b, 40)).filter(Boolean))).slice(0, 300);
  if (!bins.length) fail_('BAD', 'Tick at least one bin.', 'សូមធីកទីតាំងយ៉ាងហោចណាស់មួយ។');
  const now = new Date(), at = fmt_(now, 'yyyy-MM-dd HH:mm'), base = txnId_('CT', now);
  const sh = sheet_(SH.TASK, TASK_COLS);
  const head = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getDisplayValues()[0].map(h => String(h).trim());
  const rows = bins.map((b, i) => ({ 'Task ID': base + '-' + (i + 1), 'Assigned At': at, 'Assigned By': name_(who, user), 'Assigner Email': user.email,
    Counter: person.name || email.split('@')[0], 'Counter Email': email, Bin: b, 'Count Date': date, Note: clip_(p.note, 200), Status: 'Open', 'Seen At': '', 'Done At': '' }));
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, head.length).setNumberFormat('@').setValues(rows.map(r => head.map(h => (r[h] == null ? '' : r[h]))));
  return { n: rows.length, rows: rows.map(taskRow_) };
}
const taskRow_ = r => ({ id: r['Task ID'], at: r['Assigned At'], by: r['Assigned By'], byEmail: r['Assigner Email'], name: r.Counter, email: String(r['Counter Email'] || '').toLowerCase(),
  bin: r.Bin, date: r['Count Date'], note: r.Note, status: r.Status || 'Open', seen: r['Seen At'], done: r['Done At'] });
// Assigners see every task of the last 60 days (and all open ones); counters see only their own.
function taskList_(user) {
  const who = counter_(user), all = canAssign_(who), since = fmt_(new Date(Date.now() - 60 * 864e5), 'yyyy-MM-dd');
  const rows = objs_(SH.TASK, TASK_COLS).map(taskRow_).filter(r => r.id && (all ? (r.status === 'Open' || String(r.at) >= since) : r.email === user.email && (r.status === 'Open' || String(r.at) >= since)));
  return { rows: rows, canAssign: all, me: user.email };
}
function taskEdit_(fn) {
  const sh = sheet_(SH.TASK, TASK_COLS);
  if (sh.getLastRow() < 2) return 0;
  const v = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getDisplayValues(), head = v[0].map(h => String(h).trim()), c = n => head.indexOf(n);
  let n = 0;
  for (let i = v.length - 1; i >= 1; i--) { const o = {}; head.forEach((h, j) => { o[h] = v[i][j]; }); const res = fn(o, i + 1, sh, c); if (res) n++; }
  return n;
}
// The counter opened the call (Start): the task stops ringing on every phone.
function taskSeen_(user, p) {
  counter_(user);
  const ids = {}; (Array.isArray(p.ids) ? p.ids : []).forEach(x => { ids[String(x)] = 1; });
  const at = fmt_(new Date(), 'yyyy-MM-dd HH:mm');
  return { n: taskEdit_((o, row, sh, c) => { if (!ids[o['Task ID']] || String(o['Counter Email']).toLowerCase() !== user.email || o['Seen At']) return false; sh.getRange(row, c('Seen At') + 1).setNumberFormat('@').setValue(at); return true; }) };
}
// Assigner removes a task (own tasks; admins any).
function taskDel_(user, p) {
  const who = counter_(user);
  if (!canAssign_(who)) fail_('DENIED', 'Only admins and supervisors can remove tasks.', 'មានតែអ្នកគ្រប់គ្រង និងប្រធានក្រុមទេ។');
  const ids = {}; (Array.isArray(p.ids) ? p.ids : []).forEach(x => { ids[String(x)] = 1; });
  return { n: taskEdit_((o, row, sh) => { if (!ids[o['Task ID']] || (!who.admin && String(o['Assigner Email']).toLowerCase() !== user.email)) return false; sh.deleteRow(row); return true; }) };
}
function taskDoneBin_(user, bin, now) {
  const at = fmt_(now || new Date(), 'yyyy-MM-dd HH:mm'), B = String(bin).toUpperCase();
  taskEdit_((o, row, sh, c) => {
    if (o.Status !== 'Open' || String(o['Counter Email']).toLowerCase() !== user.email || String(o.Bin).toUpperCase() !== B) return false;
    sh.getRange(row, c('Status') + 1).setValue('Done'); sh.getRange(row, c('Done At') + 1).setNumberFormat('@').setValue(at);
    if (!o['Seen At']) sh.getRange(row, c('Seen At') + 1).setNumberFormat('@').setValue(at);
    return true;
  });
}

// ---------------------------------------------------------------- Variance investigations (Kim, 8 Dec 2026)
// Mockup https://claude.ai/artifact/3haENdDp4ZbuQX4DRJNhLD. Movements › MB51: an admin / supervisor ticks variance lines and
// assigns an investigation to a person with a due date. Each line is a case in the Variance Log (Owner, Due Date, Assignee
// Email ...). The person gets an email; the Stock Count Telegram group gets a message (bot = Script property
// TELEGRAM_BOT_TOKEN, copied from the Fuel app; group = STOCK_TG_CHAT, set by running telegramConnect once).
// Reminders (Kim OK'd): the day before the due date and every morning while overdue, to the assignee and the assigner.
function invAssign_(user, p) {
  const who = counter_(user);
  if (!canAssign_(who)) fail_('DENIED', 'Only admins and supervisors can assign investigations.', 'មានតែអ្នកគ្រប់គ្រង និងប្រធានក្រុមទេ ដែលអាចចាត់តាំងការស៊ើបអង្កេត។');
  const email = String(p.email || '').trim().toLowerCase(), person = taskPeople_(user).find(x => x.email === email);
  if (!person) fail_('BAD', 'Pick a person who has Stock Count access.', 'សូមជ្រើសអ្នកដែលមានសិទ្ធិរាប់ស្តុក។');
  const due = String(p.due || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) fail_('BAD', 'Choose the fix-by date.', 'សូមជ្រើសថ្ងៃត្រូវដោះស្រាយ។');
  const rows = (Array.isArray(p.rows) ? p.rows : []).slice(0, 500);
  if (!rows.length) fail_('BAD', 'Tick at least one variance line.', 'សូមធីកជួរខុសគ្នាយ៉ាងហោចណាស់មួយ។');
  const by = name_(who, user), level = 'mb51';
  varSaveCore_(by, { file: clip_(p.file, 120) || 'MB51', at: clip_(p.at, 40) || fmt_(new Date(), 'yyyy-MM-dd'), level: level, lines: rows.length, match: 0, matched: [], rows: rows });
  const keys = {}; rows.forEach(r => { keys[level + ':' + String(r.key || '').toUpperCase()] = 1; });
  const cases = objs_(SH.VAR, VAR_COLS), now = fmt_(new Date(), 'yyyy-MM-dd HH:mm'), mine = [];
  cases.forEach(c => { if (!keys[c.Key] || isResolved_(c.Status)) return;
    Object.assign(c, { Owner: person.name || email.split('@')[0], 'Assignee Email': email, 'Due Date': due, 'Assigned By': by, 'Assigner Email': user.email, 'Assigned At': now,
      'Task Note': clip_(p.note, 300), Status: 'Open', 'Updated By': by });
    mine.push(c); });
  writeObjs_(SH.VAR, VAR_COLS, cases);
  const sent = invNotify_(mine, 'new', { cc: p.cc ? user.email : '', email: !p.emailOff, tg: p.tg !== false });
  return { n: mine.length, cases: mine, sent: sent };
}
const invEsc_ = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const invDm_ = d => String(d || '').slice(8, 10) + '-' + String(d || '').slice(5, 7) + '-' + String(d || '').slice(0, 4);
// kind: 'new' | 'soon' | 'late'. list = cases of ONE assignee (new) or many (reminders are grouped by assignee here).
function invNotify_(list, kind, o) {
  o = o || {};
  if (!list.length) return {};
  // The link opens Movements › MB51 on exactly these cases (Kim, 8 Dec).
  const rg = list.map(c => String(c['Last Seen'] || c['First Seen'] || '').match(/\d{4}-\d{2}-\d{2}/g) || []).reduce((a, m) => a.concat(m), []).sort();
  const c0 = list[0], url = 'https://isteel-app.pages.dev/stock-count/?inv=' + encodeURIComponent(list.slice(0, 60).map(c => c['Case ID']).join(','))
    + (rg.length ? '&from=' + rg[0] + '&to=' + rg[rg.length - 1] : '');
  const head = kind === 'new' ? 'Variance investigation' : kind === 'soon' ? 'Reminder: due tomorrow' : kind === 'closed' ? 'Investigation CLOSED' : 'OVERDUE investigation';
  const line = c => [c['Case ID'], c.Material, c.Description, c.Bin || c.SLOC, (num_(c.Variance) > 0 ? '+' : '') + c.Variance + ' ' + c.UoM, c.Result].filter(Boolean).join(' · ');
  const out = { email: 0, tg: false };
  if (o.email !== false && c0['Assignee Email'] && MailApp.getRemainingDailyQuota() > 2) {
    const rows = list.map(c => '<tr><td style="padding:4px 8px;border-bottom:1px solid #dde3ea">' + invEsc_(c['Case ID']) + '</td><td style="padding:4px 8px;border-bottom:1px solid #dde3ea">' + invEsc_(c.Material) + ' ' + invEsc_(c.Description)
      + '</td><td style="padding:4px 8px;border-bottom:1px solid #dde3ea;text-align:right">' + invEsc_((num_(c.Variance) > 0 ? '+' : '') + c.Variance + ' ' + c.UoM) + '</td><td style="padding:4px 8px;border-bottom:1px solid #dde3ea">' + invEsc_(c.Result) + '</td><td style="padding:4px 8px;border-bottom:1px solid #dde3ea">' + invEsc_(invDm_(c['Due Date'])) + '</td></tr>').join('');
    const html = '<div style="font-family:Arial,sans-serif;font-size:14px;color:#14213d;max-width:720px"><div style="background:#011e41;color:#fff;padding:10px 14px;border-radius:8px 8px 0 0;font-weight:bold">ISI <span style="color:#61cbf4">STEEL</span> · ' + invEsc_(head) + '</div>'
      + '<div style="border:1px solid #dde3ea;border-top:0;border-radius:0 0 8px 8px;padding:14px;line-height:1.5"><p>' + invEsc_(c0.Owner) + ', ' + (kind === 'new' ? invEsc_(c0['Assigned By']) + ' assigned you <b>' + list.length + ' variance line' + (list.length > 1 ? 's' : '') + '</b> to investigate and fix.' : kind === 'closed' ? '<b>' + list.length + ' investigation' + (list.length > 1 ? 's are' : ' is') + ' closed</b>. No more reminders will be sent.' : 'you still have <b>' + list.length + ' open investigation' + (list.length > 1 ? 's' : '') + '</b>.')
      + '</p>' + (c0['Task Note'] && kind === 'new' ? '<p><i>' + invEsc_(c0['Task Note']) + '</i></p>' : '') + '<table style="border-collapse:collapse;font-size:13px"><tr><th align="left">Case</th><th align="left">Material</th><th>Variance</th><th align="left">Result</th><th align="left">Fix by</th></tr>' + rows + '</table>'
      + '<p>When fixed: open the case in Stock Count › 📉 Variance history, choose Reason and Action, then Resolved.</p><p><a href="' + url + '">Open Stock Count</a></p></div></div>';
    const cc = [o.cc, kind !== 'new' ? c0['Assigner Email'] : ''].filter(x => x && x !== c0['Assignee Email']).join(',');
    try { MailApp.sendEmail({ to: c0['Assignee Email'], cc: cc, subject: 'Stock Count · ' + head + ' (' + list.length + ')', htmlBody: html, body: list.map(line).join('\n'), name: 'iSteel Stock Count' }); out.email = 1; } catch (e) { console.log('mail: ' + e.message); }
  }
  if (o.tg !== false) {
    const ic = kind === 'new' ? '🔎' : kind === 'soon' ? '⏰' : kind === 'closed' ? '✅' : '🚨';
    // Telegram layout (Kim, 8 Dec): • VC-… = +2800 KG · Only in SAP
    const tgLine = c => c['Case ID'] + ' = ' + (num_(c.Variance) > 0 ? '+' : '') + c.Variance + ' ' + c.UoM + (kind === 'closed' ? (c.Action ? ' · ✔ ' + c.Action : '') : (c.Result ? ' · ' + c.Result : ''));
    const txt = ic + ' ' + invEsc_(head) + '\n👤 ' + invEsc_(c0.Owner) + (kind === 'new' ? ' · from ' + invEsc_(c0['Assigned By']) : '') + (kind === 'closed' ? ' · closed by ' + invEsc_(c0['Updated By'] || '') + ' · no more reminders' : ' · fix by ' + invEsc_(invDm_(c0['Due Date']))) + '\n'
      + list.slice(0, 15).map(c => '• ' + invEsc_(tgLine(c))).join('\n') + (list.length > 15 ? '\n… +' + (list.length - 15) : '') + (c0['Task Note'] && kind === 'new' ? '\n📝 ' + invEsc_(c0['Task Note']) : '') + '\n<a href="' + url + '">Open Stock Count</a>';
    out.tg = stockTg_(txt);
  }
  return out;
}
function stockTg_(text) {
  const token = prop_('TELEGRAM_BOT_TOKEN'), chat = prop_('STOCK_TG_CHAT');
  if (!token || !chat) return false;
  try { const r = JSON.parse(UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/sendMessage', { method: 'post', muteHttpExceptions: true,
    payload: { chat_id: chat, text: String(text).slice(0, 4000), parse_mode: 'HTML', disable_web_page_preview: 'true' } }).getContentText() || '{}'); return !!r.ok; }
  catch (e) { console.log('telegram: ' + e.message); return false; }
}
/** Run once from the editor (Kim, 8 Dec 2026): after adding @isifuelrefilling_bot to the stock group and sending any message
 *  there (e.g. /start@isifuelrefilling_bot), this finds the group, saves STOCK_TG_CHAT and says hello in it.
 *  Needs Script property TELEGRAM_BOT_TOKEN (copy it from the Fuel app's Script properties). */
function telegramConnect() {
  const token = prop_('TELEGRAM_BOT_TOKEN');
  if (!token) throw new Error('Add TELEGRAM_BOT_TOKEN in Project Settings › Script properties first (copy it from the Fuel app).');
  const api = (m, q) => JSON.parse(UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/' + m, { method: 'post', payload: q || {}, muteHttpExceptions: true }).getContentText() || '{}');
  const me = api('getMe');
  if (!me.ok) throw new Error('The bot token is not right: ' + (me.description || ''));
  const up = api('getUpdates', { limit: '100' });
  if (!up.ok) throw new Error(/webhook/i.test(up.description || '') ? 'This bot has a webhook, so it cannot list groups. Put the group id in Script property STOCK_TG_CHAT by hand.' : (up.description || 'getUpdates failed'));
  let chat = null;
  (up.result || []).forEach(u => { const m = u.message || u.my_chat_member || u.channel_post || u.edited_message; const c = m && m.chat;
    if (c && (c.type === 'group' || c.type === 'supergroup')) chat = c; });   // the newest group wins
  if (!chat) throw new Error('No group found. Send a message in the stock group (e.g. /start@' + me.result.username + '), then run telegramConnect again.');
  PropertiesService.getScriptProperties().setProperty('STOCK_TG_CHAT', String(chat.id));
  api('sendMessage', { chat_id: String(chat.id), parse_mode: 'HTML', text: '✅ <b>Stock Count · ការរាប់ស្តុក</b>\nក្រុមនេះនឹងទទួលការចាត់តាំងស៊ើបអង្កេតខុសគ្នា និងការរំលឹក។\nThis group will get variance investigations and reminders.' });
  const msg = 'Connected to "' + chat.title + '" (' + chat.id + ').';
  console.log(msg);
  return msg;
}
// Once a day (from the hourly sapAutoTick): due tomorrow or overdue, grouped by assignee.
function invRemind_() {
  const props = PropertiesService.getScriptProperties(), today = fmt_(new Date(), 'yyyy-MM-dd');
  if (props.getProperty('INV_REM_DAY') === today) return;
  props.setProperty('INV_REM_DAY', today);
  const tmr = fmt_(new Date(Date.now() + 864e5), 'yyyy-MM-dd'), by = {};
  objs_(SH.VAR, VAR_COLS).forEach(c => { if (isResolved_(c.Status) || !c['Assignee Email'] || !/^\d{4}-\d{2}-\d{2}$/.test(c['Due Date'])) return;
    const k = c['Due Date'] < today ? 'late' : c['Due Date'] === tmr ? 'soon' : ''; if (!k) return;
    (by[k + '|' + c['Assignee Email']] = by[k + '|' + c['Assignee Email']] || []).push(c); });
  Object.keys(by).forEach(k => invNotify_(by[k], k.split('|')[0], {}));
}
