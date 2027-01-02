// Transfer a batch the stock list has none of; PSA keeps the phone's transfer number. Run: node apps-script-stock-count/tests/otherbatch.js
'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'Stock.gs'), 'utf8');
const grab = name => { const a = src.indexOf('function ' + name + '('), b = src.indexOf('\n}\n', a); return src.slice(a, b + 2); };
const appended = [], ledger = [], books = [];
const stock = { A: [{ bin: 'A', material: '1', desc: 'Coil', batch: 'X1', sloc: '1021', uom: 'KG', pcsPerBundle: 1, book: 100 }], B: [] };
const ctx = { SH: { STK: 'stk' }, STK_COLS: [], counter_: () => ({}), posted_: () => null, activeBin_: b => ({ bin: b }), transferOk: () => '', isPsa_: () => false, prop_: () => '',
  stock_: b => (stock[b] || (b === '' ? stock.A : [])), findLine_: (l, bin, p) => l.find(x => x.material === p.material && x.batch === p.batch),
  pm_: () => ({}), clip_: v => String(v == null ? '' : v), fail_: (c, m) => { throw new Error(c + ': ' + m); },
  sheet_: () => ({ appendRow: r => appended.push(r) }), moveOk: (t, q, book) => (!(q > 0) ? 'qty' : t !== 'IN' && q > book ? 'more than stock' : ''),
  txnId_: () => 'TR1', balanceAfter: (t, q, b) => (t === 'TRANSFER IN' ? b + q : b - q), ledgerRow_: (id, now, type, bin, s, qty, bal) => ({ type, bin, batch: s.batch, qty, bal }),
  ledgerAppend_: r => ledger.push(...r), setBook_: (sh, s, q) => books.push([s.bin, s.batch, q]), name_: () => 'me' };
vm.createContext(ctx);
vm.runInContext(grab('newLine_') + grab('transfer_'), ctx);
assert.throws(() => ctx.transfer_({}, { bin: 'A', toBin: 'B', material: '1', batch: 'NEW', qty: 5 }), /NOLINE/);
assert.throws(() => ctx.transfer_({}, { bin: 'A', toBin: 'B', material: '1', batch: 'X1', qty: 500, otherBatch: true }), /more than stock/);
assert.strictEqual(appended.length, 0);
ctx.stock_ = b => (b === 'A' || b === '' ? stock.A.slice() : []);
const out = ctx.transfer_({}, { bin: 'A', toBin: 'B', material: '1', batch: 'NEW', qty: 5, otherBatch: true, desc: 'Coil', uom: 'KG' });
assert.deepStrictEqual([out.balance, out.toBalance], [-5, 5]);
assert.strictEqual(appended.length, 2);
assert.deepStrictEqual(books, [['A', 'NEW', -5], ['B', 'NEW', 5]]);
assert.strictEqual(ledger.length, 2);
assert(/\^TR\\d\{12\}-\[0-9A-F\]\{4\}\$/.test(grab('psaPost_')));
console.log('Unlisted batch transfer tests: passed');
