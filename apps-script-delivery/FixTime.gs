/**
 * One-off fix (17 Dec 2026): until the sheet time zone was set to Bangkok it was US Pacific, so every time the sheet
 * stored was 15 h early (Time Log "Date & Time of Record", Trips Gate In / Gate Out).
 * 1. Run fixTime15hPreview  -> read the log: counts and a few before/after examples. Nothing changes.
 * 2. Run fixTime15h         -> adds 15 h to every time EARLIER than the cut-off below, once only.
 *    Old values are saved on the tab "Time Fix Backup", and fixTime15hUndo puts them back.
 * Only rows made by this app are touched (Time Log Key No. with a step number, e.g. 26-12-17-993-04, and all of Trips);
 * the old AppSheet rows from September on are correct and stay as they are.
 * Times at or after the cut-off were written after the zone was fixed, so they are left alone
 * (there is a clean gap: wrong times end about 07:15 on 17 Dec, right ones start about 22:15).
 */
const TF_HOURS = 15;
// newKeys: only rows made by this app (Key No. like 26-12-17-993-04). The old AppSheet rows (26-09-01-001) were always right.
// 'day' columns hold a date saved as midnight, which the wrong zone turned into 09:00 the day before; only those are moved.
const TF_TARGETS = [
  { tab: 'Time Log', newKeys: true, cols: [{ name: 'Date & Time of Record', kind: 'time' }, { name: 'Date of Record', kind: 'day' }] },
  { tab: 'Trips', cols: [{ name: 'Gate In Time', kind: 'time' }, { name: 'Gate Out Time', kind: 'time' }] },
];
const TF_BACKUP = 'Time Fix Backup';

function tfCutoff_() { return new Date(2026, 11, 17, 12, 0, 0).getTime(); }   // 17 Dec 2026 12:00, script zone (Phnom Penh = Bangkok)

/** The cells that need +15 h: [{tab, row, col, old(Date)}] plus counts. */
function tfScan_() {
  const cut = tfCutoff_(), floor = new Date(2025, 0, 1).getTime(), ss = ss_();
  const cells = [], stat = {};
  TF_TARGETS.forEach(t => {
    const sh = ss.getSheetByName(t.tab);
    if (!sh) { stat[t.tab] = 'tab not found'; return; }
    const last = sh.getLastRow(), head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(h => String(h).trim());
    const keys = t.newKeys && last > 1 ? sh.getRange(2, 1, last - 1, 1).getValues().map(r => String(r[0]).split('-').length >= 5) : null;
    t.cols.forEach(col => {
      const name = col.name, c = head.indexOf(name);
      if (c < 0 || last < 2) { stat[t.tab + ' / ' + name] = 'column not found'; return; }
      const rng = sh.getRange(2, c + 1, last - 1, 1), vals = rng.getValues(), fm = rng.getFormulas();
      let shift = 0, fresh = 0, text = 0, formula = 0, blank = 0;
      vals.forEach((r, i) => {
        const v = r[0];
        if (v === '' || v == null) { blank++; return; }
        if (fm[i][0]) { formula++; return; }
        if (!(v instanceof Date)) { text++; return; }
        if (keys && !keys[i]) { fresh++; return; }   // old AppSheet row: leave alone
        const ms = v.getTime();
        if (col.kind === 'day') {
          if (ms < floor || v.getHours() !== 9 || v.getMinutes() !== 0) { fresh++; return; }
        } else if (ms >= cut || ms < floor) { fresh++; return; }
        shift++; cells.push({ tab: t.tab, row: i + 2, col: c + 1, old: v });
      });
      stat[t.tab + ' / ' + name] = { 'to shift': shift, 'already right / old AppSheet row': fresh, 'text (skipped)': text, 'formula (skipped)': formula, blank: blank };
    });
  });
  return { cells: cells, stat: stat };
}

function fixTime15hPreview() {
  const s = tfScan_(), f = d => Utilities.formatDate(d, TZ, 'yyyy-MM-dd HH:mm:ss');
  Logger.log('Cut-off: times before ' + f(new Date(tfCutoff_())) + ' get +' + TF_HOURS + ' h');
  Logger.log(JSON.stringify(s.stat, null, 1));
  const pick = s.cells.length > 6 ? s.cells.slice(0, 3).concat(s.cells.slice(-3)) : s.cells;
  pick.forEach(c => Logger.log(c.tab + ' row ' + c.row + ': ' + f(c.old) + '  ->  ' + f(new Date(c.old.getTime() + TF_HOURS * 3600000))));
  Logger.log('Total cells to change: ' + s.cells.length + '. Nothing was changed. Run fixTime15h to apply.');
}

function fixTime15h() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('TIMEFIX_DONE')) throw new Error('Already applied on ' + props.getProperty('TIMEFIX_DONE') + '. Run fixTime15hUndo first if you need to redo it.');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Busy, try again');
  try {
    const s = tfScan_(), ss = ss_();
    if (!s.cells.length) { Logger.log('Nothing to change.'); return; }
    let bk = ss.getSheetByName(TF_BACKUP);
    if (!bk) { bk = ss.insertSheet(TF_BACKUP); bk.appendRow(['Tab', 'Row', 'Col', 'Old time', 'Fixed on']); }
    const now = new Date();
    const rows = s.cells.map(c => [c.tab, c.row, c.col, c.old, now]);
    bk.getRange(bk.getLastRow() + 1, 1, rows.length, 5).setValues(rows);
    SpreadsheetApp.flush();
    const byTab = {};
    s.cells.forEach(c => { (byTab[c.tab + '|' + c.col] = byTab[c.tab + '|' + c.col] || []).push(c); });
    Object.keys(byTab).forEach(k => {
      const list = byTab[k], sh = ss.getSheetByName(list[0].tab), col = list[0].col;
      const lastRow = sh.getLastRow(), rng = sh.getRange(2, col, lastRow - 1, 1), vals = rng.getValues();
      list.forEach(c => { vals[c.row - 2][0] = new Date(c.old.getTime() + TF_HOURS * 3600000); });
      rng.setValues(vals);   // blank/text/formula cells are written back as read, so they stay as they were
    });
    props.setProperty('TIMEFIX_DONE', Utilities.formatDate(now, TZ, 'yyyy-MM-dd HH:mm'));
    Logger.log('Done: ' + s.cells.length + ' times moved +' + TF_HOURS + ' h. Old values are on the tab "' + TF_BACKUP + '".');
  } finally { lock.releaseLock(); }
}

function fixTime15hUndo() {
  const ss = ss_(), bk = ss.getSheetByName(TF_BACKUP);
  if (!bk || bk.getLastRow() < 2) throw new Error('No backup to undo.');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Busy, try again');
  try {
    const rows = bk.getRange(2, 1, bk.getLastRow() - 1, 4).getValues();
    const by = {};
    rows.forEach(r => { (by[r[0] + '|' + r[2]] = by[r[0] + '|' + r[2]] || []).push(r); });
    Object.keys(by).forEach(k => {
      const list = by[k], sh = ss.getSheetByName(list[0][0]), col = list[0][2];
      const rng = sh.getRange(2, col, sh.getLastRow() - 1, 1), vals = rng.getValues();
      list.forEach(r => { vals[r[1] - 2][0] = r[3]; });
      rng.setValues(vals);
    });
    bk.getRange(2, 1, bk.getLastRow() - 1, 5).clearContent();
    PropertiesService.getScriptProperties().deleteProperty('TIMEFIX_DONE');
    Logger.log('Undone: ' + rows.length + ' times put back.');
  } finally { lock.releaseLock(); }
}
