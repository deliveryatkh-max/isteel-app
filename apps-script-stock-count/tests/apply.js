// Apply-count test: plan, apply (book qty, ledger, log, backup copy) and undo, on in-memory sheets.
// Run: node apps-script-stock-count/tests/apply.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const sheets = {};
function mk(name, grid) {
  const sh = { grid, getName: () => name, getLastRow: () => grid.length, getLastColumn: () => (grid[0] || []).length, getMaxRows: () => 1000, setFrozenRows() {},
    appendRow: r => grid.push(r.slice()), copyTo: () => { const c = mk('copy', grid.map(r => r.slice())); return { setName: n => { sheets[n] = c; c.getName = () => n; return c; } }; },
    getRange: (r, c, nr, nc) => { nr = nr || 1; nc = nc || 1; const rg = {
      getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => { const v = (grid[r - 1 + i] || [])[c - 1 + j]; return v == null ? '' : v; })),
      getDisplayValues: () => rg.getValues().map(x => x.map(String)),
      setValue: v => { while (grid.length < r) grid.push([]); grid[r - 1][c - 1] = v; return rg; },
      setValues: vs => { vs.forEach((row, i) => { while (grid.length < r + i) grid.push([]); row.forEach((v, j) => { grid[r - 1 + i][c - 1 + j] = v; }); }); return rg; },
      setFontWeight: () => rg, setBackground: () => rg, setFontColor: () => rg, setNumberFormat: () => rg }; return rg; } };
  return sh;
}
const head = ['Bin', 'Material', 'Description', 'Batch', 'SLOC', 'UoM', 'Pcs per Bundle', 'Book Qty', 'Count Date', 'Counted Qty'];
const row = (bin, mat, batch, uom, book, date, counted) => [bin, mat, 'd', batch, 'G321', uom, 1, book, date || '', counted == null ? '' : counted];
sheets['Stock On Hand'] = mk('Stock On Hand', [head,
  row('A', '1', 'M1', 'KG', 100, '2026-12-27', 100),   // matches
  row('A', '1', 'Q1', 'KG', 200, '2026-12-27', 150),   // qty differs
  row('A', '1', 'G1', 'KG', 300),                      // not scanned -> 0
  row('A', '2', 'C9', 'KG', 0, '2026-12-27', 500),     // coil found here, listed in B -> moved
  row('B', '2', 'C9', 'KG', 500),
  row('A', '3', 'P1', 'PC', 0, '2026-12-27', 10),      // pipes found: other bins keep theirs
  row('B', '3', 'P1', 'PC', 40),
  row('C', '4', 'X1', 'KG', 70)]);                     // bin not counted: untouched
const ctx = { console, SpreadsheetApp: { flush() {}, getActive: () => ({ getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = mk(n, [])), getSheets: () => Object.values(sheets), deleteSheet() {} }), openById: () => { throw new Error('no master'); } },
  CacheService: { getScriptCache: () => ({ get: k => (String(k).startsWith('who_') ? JSON.stringify({ Name: 'Kim', admin: true }) : null), put() {} }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: () => null, setProperty() {} }) },
  Utilities: { formatDate: (d, z, f) => (f === 'yyyy-MM-dd' ? '2026-12-27' : f === 'HH:mm' ? '18:00' : f === 'yyyy-MM-dd HH:mm' ? '2026-12-27 18:00' : '261227180000'), getUuid: () => 'abcd1234',
    computeDigest: (a, s) => [...Buffer.from(s)], base64Encode: b => Buffer.from(b).toString('base64'), DigestAlgorithm: {}, Charset: {} },
  ContentService: {}, DriveApp: {}, UrlFetchApp: {}, LockService: {}, ScriptApp: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'rules.gs'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'Stock.gs'), 'utf8') + `
this.plan = p => applyPlan_({ email: 'a@b' }, p); this.apply = p => applyDo_({ email: 'a@b' }, p); this.undo = p => applyUndo_({ email: 'a@b' }, p);`, ctx);
const j = x => JSON.parse(JSON.stringify(x));
const books = () => sheets['Stock On Hand'].grid.slice(1).map(r => Number(r[7]));
const before = books();
const plan = j(ctx.plan({ since: '2026-12-27' }));
assert.deepStrictEqual(plan.lines.map(l => l.st), ['ok', 'qty', 'gone', 'mv', 'new']);
assert.strictEqual(plan.lines[3].from, 'B');
assert.throws(() => ctx.apply({ since: '2026-12-27', sig: 'old' }), /CHANGED/);
const res = j(ctx.apply({ since: '2026-12-27', sig: plan.sig }));
assert.deepStrictEqual(books(), [100, 150, 0, 500, 0, 10, 40, 70]);
assert.strictEqual(res.n, 5);
assert.strictEqual(sheets['Apply Log'].grid.length, 6);
assert.strictEqual(sheets['Stock Ledger'].grid.length, 6);
assert.ok(sheets['Stock before ' + res.id]);
assert.deepStrictEqual(j(ctx.plan({ since: '2026-12-27' })).lines.map(l => l.st), ['ok', 'ok', 'ok', 'ok']);   // nothing left to do
assert.strictEqual(j(ctx.undo({ id: res.id })).n, 5);
assert.deepStrictEqual(books(), before);
const again = j(ctx.plan({ since: '2026-12-27' }));
ctx.apply({ since: '2026-12-27', sig: again.sig, skip: [again.lines[2].id] });   // unticked line stays
assert.deepStrictEqual(books(), [100, 150, 300, 500, 0, 10, 40, 70]);
// Count rows carry Actual Bin (where counted) and SAP Bin (where the stock list has it).
sheets['Bin Master'] = mk('Bin Master', [['STORAGE BIN', 'Warehouse', 'Active'], ['A', 'W', 'Yes']]);
sheets.Counts = mk('Counts', [['Count ID', 'Actual Bin', 'SAP Bin', 'SKU', 'Batch No']]);
sheets['Stock On Hand'] = mk('Stock On Hand', [head, row('A', '1', 'M1', 'KG', 100), row('A', '2', 'C9', 'KG', 0), row('B', '2', 'C9', 'KG', 500)]);
vm.runInContext("this.count = c => submit_({ email: 'a@b' }, c);", ctx);
ctx.count({ bin: 'A', lines: [{ material: '1', batch: 'M1', sloc: 'G321', kg: '100', bundles: '', pieces: '' }, { material: '2', batch: 'C9', sloc: 'G321', kg: '500', bundles: '', pieces: '' }] });
assert.deepStrictEqual(j(sheets.Counts.grid.slice(1).map(r => r.slice(1, 3))), [['A', 'A'], ['A', 'B']]);
// A movement or count with no SLoc finds the bin's only line of that material and batch.
vm.runInContext("this.find = (st, l) => findLine_(st, 'A', l);", ctx);
const two = [{ material: '1', batch: 'B', sloc: '1021' }];
assert.strictEqual(ctx.find(two, { material: '1', batch: 'B', sloc: '' }), two[0]);
assert.strictEqual(ctx.find(two, { material: '1', batch: 'B', sloc: '1020' }), undefined);
assert.strictEqual(ctx.find(two.concat({ material: '1', batch: 'B', sloc: '1020' }), { material: '1', batch: 'B', sloc: '' }), undefined);
console.log('Apply count tests: passed');
