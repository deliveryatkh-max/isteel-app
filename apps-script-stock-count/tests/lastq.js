// Last Q Variance tab -> Count report (Kim, 29 Dec 2026). Run: node apps-script-stock-count/tests/lastq.js
'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, 'undo.js'), 'utf8').split("const line = (batch")[0]
  .replace("this.undo = p => countUndo_({ email: 'a@b' }, p);", "this.undo = p => countUndo_({ email: 'a@b' }, p); this.lastQ = () => lastQ_({ email: 'a@b' });");
eval(src + `
assert.deepStrictEqual(JSON.parse(JSON.stringify(ctx.lastQ())), { q: '', rows: [] });
sheets['Last Q Variance'] = mk('Last Q Variance', [['Q', 'Material', 'Batch', 'Bin', 'UoM', 'Difference', 'Reason'],
  ['Q2-2026', '1', 'A', 'X', 'KG', '5', ''], ['Q3-2026', '2', '000123', 'Y', 'KG', '-1,942', 'why'], ['Q3-2026', '3', 'B', 'Z', 'PC', '', '']]);
assert.deepStrictEqual(JSON.parse(JSON.stringify(ctx.lastQ())), { q: 'Q3-2026', rows: [['2', '000123', 'Y', 'KG', -1942, 'why']] });
console.log('Last Q Variance tests: passed');
`);
