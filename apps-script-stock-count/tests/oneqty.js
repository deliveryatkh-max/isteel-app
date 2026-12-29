// One Counted Qty column (Kim, 29 Dec 2026). Run: node apps-script-stock-count/tests/oneqty.js
'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, 'undo.js'), 'utf8').split("const line = (batch")[0]
  .replace("this.undo = p => countUndo_({ email: 'a@b' }, p);", "this.undo = p => countUndo_({ email: 'a@b' }, p); this.hist = () => countHist_({ email: 'a@b' }, { all: true });")
  .replace("'Counted Qty Bundle', 'Counted Qty Kg', 'Counted Qty Pcs', 'Remark', 'Counted By']]", "'Counted Qty', 'Remark', 'Counted By', 'OH UoM']]");
eval(src + `
ctx.count({ bin: 'A', lines: [{ material: '1', batch: 'M1', sloc: '1021', kg: '90', bundles: '', pieces: '' }] });
const head = sheets.Counts.grid[0];
assert.strictEqual(sheets.Counts.grid[1][head.indexOf('Counted Qty')], 90);
const h = JSON.parse(JSON.stringify(ctx.hist()));
assert.deepStrictEqual(h.rows[0].slice(10), ['', '90', '']);
sheets.Counts.grid.push(['x', 'Count', '2026-12-27', '23:59', 'A', '2', 'B', '1021', '0', '9,284', '', '', 'M']);
const m = JSON.parse(JSON.stringify(ctx.hist())).rows.find(r => r[4] === '2');
assert.deepStrictEqual(m.slice(10), ['', '', '9284']);
console.log('One quantity column tests: passed');
`);
