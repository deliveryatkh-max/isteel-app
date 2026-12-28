// Paper count upload and its undo, on in-memory sheets.
// Run: node apps-script-stock-count/tests/undo.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const sheets = {};
function mk(name, grid) {
  const sh = { grid, getName: () => name, getLastRow: () => grid.length, getLastColumn: () => (grid[0] || []).length, getMaxRows: () => 1000, setFrozenRows() {},
    appendRow: r => grid.push(r.slice()), deleteRows: (at, n) => grid.splice(at - 1, n), copyTo: () => { const c = mk('copy', grid.map(r => r.slice())); return { setName: n => { sheets[n] = c; c.getName = () => n; return c; } }; },
    getRange: (r, c, nr, nc) => { nr = nr || 1; nc = nc || 1; const rg = {
      getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => { const v = (grid[r - 1 + i] || [])[c - 1 + j]; return v == null ? '' : v; })),
      getDisplayValues: () => rg.getValues().map(x => x.map(String)),
      setValue: v => { while (grid.length < r) grid.push([]); grid[r - 1][c - 1] = v; return rg; },
      setValues: vs => { vs.forEach((row, i) => { while (grid.length < r + i) grid.push([]); row.forEach((v, j) => { grid[r - 1 + i][c - 1 + j] = v; }); }); return rg; },
      setFontWeight: () => rg, setBackground: () => rg, setFontColor: () => rg, setNumberFormat: () => rg }; return rg; } };
  return sh;
}
const two = n => String(n).padStart(2, '0');
const fmt = (d, z, f) => { const t = new Date(d.getTime() + 7 * 36e5), day = `${t.getUTCFullYear()}-${two(t.getUTCMonth() + 1)}-${two(t.getUTCDate())}`, hm = `${two(t.getUTCHours())}:${two(t.getUTCMinutes())}`;
  return f === 'yyyy-MM-dd' ? day : f === 'HH:mm' ? hm : f === 'yyyy-MM-dd HH:mm' ? day + ' ' + hm : day.replace(/-/g, '').slice(2) + hm.replace(':', '') + '00'; };
let admin = true;
const ctx = { console, SpreadsheetApp: { flush() {}, getActive: () => ({ getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = mk(n, [])), getSheets: () => Object.values(sheets), deleteSheet() {} }), openById: () => { throw new Error('no master'); } },
  CacheService: { getScriptCache: () => ({ get: k => (String(k).startsWith('who_') ? JSON.stringify({ Name: 'Kim', admin: admin }) : null), put() {}, remove() {} }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: () => null, setProperty() {} }) }, Session: { getScriptTimeZone: () => 'Asia/Bangkok' },
  Utilities: { formatDate: fmt, parseDate: s => new Date(s.replace(' ', 'T') + ':00+07:00'), getUuid: () => 'abcd1234',
    computeDigest: (a, s) => [...Buffer.from(s)], base64Encode: b => Buffer.from(b).toString('base64'), DigestAlgorithm: {}, Charset: {} },
  ContentService: {}, DriveApp: {}, UrlFetchApp: {}, LockService: {}, ScriptApp: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'rules.gs'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'Stock.gs'), 'utf8') + `
this.count = c => submit_({ email: 'a@b' }, c); this.undo = p => countUndo_({ email: 'a@b' }, p);`, ctx);
sheets['Bin Master'] = mk('Bin Master', [['STORAGE BIN', 'Warehouse', 'Active'], ['A', 'W', 'Yes']]);
sheets.Counts = mk('Counts', [['Count ID', 'Type', 'Date', 'Time', 'Actual Bin', 'SKU', 'Batch No', 'Sloc', 'On Hand', 'Counted Qty Bundle', 'Counted Qty Kg', 'Counted Qty Pcs', 'Remark', 'Counted By']]);
sheets['Stock On Hand'] = mk('Stock On Hand', [['Bin', 'Material', 'Description', 'Batch', 'SLOC', 'UoM', 'Pcs per Bundle', 'Book Qty', 'Counted Qty Bundle', 'Counted Qty Kg', 'Counted Qty Pcs', 'Total Counted Qty Kg', 'Difference', 'Count Date', 'Count Time', 'Counted Qty', 'Counted By'],
  ['A', '1', 'd', 'M1', '1021', 'KG', 1, 100, '', '', '', '', '', '', '', '', ''], ['A', '1', 'd', 'M2', '1021', 'KG', 1, 200, '', '', '', '', '', '', '', '', '']]);
const line = (batch, kg, remark) => ({ material: '1', batch: batch, sloc: '1021', kg: kg, bundles: '', pieces: '', remark: remark });
const j = x => JSON.parse(JSON.stringify(x));
const counted = () => sheets['Stock On Hand'].grid.slice(1).map(r => [String(r[9]), String(r[16])]);
ctx.count({ bin: 'A', lines: [line('M1', '90', '')] });
const before = j(sheets.Counts.grid), was = counted();
ctx.count({ bin: 'A', paper: 'Sophal', lines: [line('M1', '80', 'Paper P261228150000 · Sophal'), line('M2', '50', 'Paper P261228150000 · Sophal')] });
assert.strictEqual(sheets.Counts.grid.length, 4);
assert.strictEqual(sheets.Counts.grid[3][13], 'Sophal (paper)');
assert.deepStrictEqual(counted().map(x => x[0]), ['80', '50']);
admin = false;
assert.throws(() => ctx.undo({ tag: 'P261228150000' }), /DENIED|admin/i);
admin = true;
assert.throws(() => ctx.undo({ tag: 'P2612' }), /BAD|Unknown/);
assert.strictEqual(j(ctx.undo({ tag: 'P261228150000' })).rows, 2);
assert.deepStrictEqual(j(sheets.Counts.grid), before);
assert.deepStrictEqual(counted().map(x => x[0]), was.map(x => x[0]));
assert.strictEqual(counted()[0][1], 'Kim');
assert.strictEqual(j(ctx.undo({ tag: 'P261228150000' })).rows, 0);
console.log('Paper upload undo tests: passed');
