// New counts fill WH Group, Product group, Group L1 and L2. Run: node apps-script-stock-count/tests/groups.js
'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, 'undo.js'), 'utf8').split("const line = (batch")[0]
  .replace("'Counted Qty Bundle', 'Counted Qty Kg', 'Counted Qty Pcs', 'Remark', 'Counted By']]", "'Counted Qty Kg', 'Remark', 'Counted By', 'WH Group', 'Product group', 'Group L1', 'Group L2']]");
eval(src + `
ctx.whMap_ = () => ({ bin: { A: 'WH IB' }, sloc: { '1021': 'WH OB' } });
ctx.pm_ = () => ({ '1': { group1: 'Trading Goods', group2: 'Trading Goods', group3: 'I-Beam' } });
ctx.count({ bin: 'A', lines: [{ material: '1', batch: 'M1', sloc: '1021', kg: '90', bundles: '', pieces: '' }] });
const g = sheets.Counts.grid, head = g[0], v = h => g[1][head.indexOf(h)];
assert.deepStrictEqual(['WH Group', 'Product group', 'Group L1', 'Group L2'].map(v), ['WH IB', 'I-Beam', 'Trading Goods', 'Trading Goods']);
console.log('Count group columns tests: passed');
`);
